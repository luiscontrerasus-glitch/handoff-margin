import { createHash } from 'node:crypto';
import { predictionSchema } from './contracts.ts';
import type { Candidate, DecisionRecord, DocumentInput, Extractor, Finding, SourceDocument, VerifiedTask } from './contracts.ts';
import { parsePacket, resolveEvidence } from './documents.ts';
import { calendarDate, clinicalContent, normalizePhone } from './logistics.ts';
import { indexPacket, isHistorical, uniqueEvidence } from './packet-context.ts';
import type { SourceIssue } from './packet-context.ts';
import { anchorKey, reconcilePacket, taskKey } from './reconcile.ts';

interface AuditResult {
  documents: SourceDocument[];
  model: string;
  candidates: Candidate[];
  tasks: VerifiedTask[];
  findings: Finding[];
  decisions: DecisionRecord[];
}

export async function extractPacket(inputs: DocumentInput[], model: Extractor, timeoutMs = 5_000): Promise<AuditResult> {
  const documents = await parsePacket(inputs);
  const controller = new AbortController();
  const signal = controller.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error('Task extraction timed out. No handoff was produced.');
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    const output = await Promise.race([model.predict(documents, signal), deadline]);
    const candidates = predictionSchema.parse(output);
    return { documents, model: model.name, candidates, ...verifyCandidates(documents, candidates) };
  } finally {
    clearTimeout(timer);
  }
}

export function verifyCandidates(documents: SourceDocument[], candidates: Candidate[]): Pick<AuditResult, 'tasks' | 'findings' | 'decisions'> {
  const index = indexPacket(documents);
  const sources = new Map(index.instructions.map((row) => [anchorKey(row.anchor), row]));
  const { resolutions, comparison } = reconcilePacket(index);
  const tasksByKey = new Map<string, VerifiedTask>();
  const tasksByAnchor = new Map<string, VerifiedTask>();
  const findings: Finding[] = [];
  const decisions: DecisionRecord[] = [];
  const recordFinding = (issue: SourceIssue, taskIds: string[]) => findings.push({ ...issue, taskIds: [...new Set(taskIds)] });

  for (const [candidateIndex, candidate] of candidates.entries()) {
    const { evidence, kind, date, phone } = candidate;
    const summary = {
      candidateIndex, kind, proposedAction: kind.replaceAll('_', ' '), proposedFields: { date, phone },
      extractionConfidence: candidate.confidence ?? null,
    };
    const reject = (evidenceValidity: DecisionRecord['evidenceValidity'], issue: SourceIssue) => {
      recordFinding(issue, []);
      decisions.push({
        ...summary, taskId: null, status: 'rejected', evidenceValidity, supportingEvidence: [],
        conflictingEvidence: issue.evidence, supersessionEvidence: [], reasonCodes: [issue.code],
        missingInformation: [], conditions: [], reviewerChecks: [issue.message],
      });
    };
    const line = resolveEvidence(documents, evidence);
    if (!line) {
      reject('invalid_citation', { type: 'invalid_evidence', code: 'invalid_citation', category: 'evidence', message: 'The proposed citation cannot be located in this source version.', evidence: [] });
      continue;
    }
    const key = anchorKey(evidence);
    const source = sources.get(key);
    const document = documents.find(({ id }) => id === evidence.documentId)!;
    if (!source || kind !== source.kind) {
      const code = isHistorical(document, line) ? 'historical_source' : clinicalContent.test(line.text) ? 'clinical_content' : 'unrelated_action';
      reject('unsupported_action', { type: 'unsupported_action', code, category: 'action', message: 'This evidence does not support the proposed current logistics action.', evidence: [evidence] });
      continue;
    }
    if (evidence.start > source.actionStart || evidence.end < Math.min(source.targetEnd, line.text.trimEnd().length)) {
      reject('invalid_citation', { type: 'invalid_evidence', code: 'invalid_citation', category: 'evidence', message: 'The citation must include the action and its target. Check the full source line.', evidence: [evidence] });
      continue;
    }
    const printedDate = calendarDate(date);
    const supportedDates = [source.inlineDate, source.date];
    const dateMismatch = date !== null && !supportedDates.some((value) => printedDate ? printedDate === calendarDate(value) : date === value);
    const phoneMismatch = phone !== null && ![source.inlinePhone, source.phone].some((value) => normalizePhone(phone) === normalizePhone(value));
    if (dateMismatch || phoneMismatch) {
      reject('unsupported_field', { type: 'unsupported_field', code: 'unsupported_field', category: dateMismatch ? 'date' : 'phone', message: 'A proposed field is unsupported or belongs to a different instruction.', evidence: source.evidence });
      continue;
    }

    const resolution = resolutions.get(key)!;
    const identity = JSON.stringify([taskKey(source), resolution.status]);
    let task = tasksByKey.get(identity);
    if (!task) {
      const id = createHash('sha256').update(identity).digest('hex').slice(0, 20);
      task = {
        id, kind, description: source.text, target: source.target, visitId: source.visitId,
        date: source.date, phone: source.phone, location: source.location, time: source.time, evidence: source.evidence, status: resolution.status,
      };
      tasksByKey.set(identity, task);
    } else {
      task.evidence = uniqueEvidence([...task.evidence, ...source.evidence]);
    }
    tasksByAnchor.set(key, task);
    for (const issue of resolution.issues) recordFinding(issue, [task.id]);
    const related = [...resolution.issues, ...comparison.filter(({ anchors }) => anchors.includes(key)).map(({ issue }) => issue)];
    const decision: DecisionRecord = {
      ...summary, proposedAction: source.text, taskId: task.id, status: resolution.status, evidenceValidity: 'supported',
      supportingEvidence: source.evidence,
      conflictingEvidence: uniqueEvidence(related.filter(({ type }) => type === 'contradiction' || type === 'ambiguity' || type === 'cancellation').flatMap((issue) => issue.evidence)),
      supersessionEvidence: resolution.correctionEvidence,
      reasonCodes: [...new Set(related.map(({ code }) => code))],
      missingInformation: [...new Set(related.filter(({ type }) => type === 'missing_detail').map(({ category }) => category))],
      conditions: source.conditions,
      reviewerChecks: [...new Set(related.map(({ message }) => message))],
    };
    if (decision.status === 'ready_for_review') {
      decision.reasonCodes.push('source_supported');
      decision.reviewerChecks.push('Compare the action and logistical details with the source before approving.');
    }
    decisions.push(decision);
  }

  for (const { anchors, issue } of comparison) {
    const taskIds = anchors.flatMap((anchor) => tasksByAnchor.get(anchor)?.id ?? []);
    if (taskIds.length) recordFinding(issue, taskIds);
  }
  const uniqueFindings = new Map(findings.map((issue, index) => [
    issue.taskIds.length ? JSON.stringify([issue.code, issue.category, issue.taskIds, issue.evidence.map(anchorKey)]) : `rejected:${index}`,
    issue,
  ]));
  return { tasks: [...tasksByKey.values()], findings: [...uniqueFindings.values()], decisions };
}
