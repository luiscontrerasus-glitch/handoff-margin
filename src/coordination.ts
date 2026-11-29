import type { Evidence, Finding, SourceDocument, VerifiedTask } from './contracts.ts';
import { resolveEvidence } from './documents.ts';
import { calendarDate } from './logistics.ts';
import type { WorkflowStore } from './workflow.ts';

type Packet = NonNullable<ReturnType<WorkflowStore['workspace']>['active']>;
export type Coordination = ReturnType<typeof projectCoordination>;
const actionable = new Set(['approved', 'assigned', 'completed']);
const unresolved = new Set(['missing_detail', 'ambiguity', 'contradiction', 'unsupported_field', 'invalid_evidence']);

const fields: Partial<Record<Finding['category'], string>> = {
  date: 'date', time: 'reporting time', location: 'location or destination', phone: 'contact number',
  purpose: 'purpose', authority: 'current instruction', cancellation: 'appointment affected by the cancellation',
  supersession: 'current instruction', evidence: 'source passage',
};

function evidenceSpans(documents: SourceDocument[], references: Evidence[]) {
  const exact = references.filter((ref) => resolveEvidence(documents, ref));
  return [...new Map(exact.map((ref) => [`${ref.documentId}:${ref.page}:${ref.line}:${ref.start}:${ref.end}`, ref])).values()]
    .map((ref) => ({ ...ref, filename: documents.find(({ id }) => id === ref.documentId)!.filename }));
}

function explicitDeadline(task: VerifiedTask, documents: SourceDocument[], date: string | null) {
  if (!date || task.kind !== 'submit' || !task.visitId) return null;
  const reference = task.visitId.toUpperCase();
  const linked = task.evidence.find(({ quote }) => quote.toUpperCase().startsWith(`REFERENCE ${reference}. SUBMIT `));
  if (!linked) return null;
  const observations = documents.flatMap((doc) => doc.lines.flatMap(({ text, line, page }) => {
    const match = /^Reference ([A-Z0-9-]+)\. Deadline: (.+?)\.$/i.exec(text);
    if (!match || match[1]?.toUpperCase() !== reference) return [];
    return [{
      date: calendarDate(match[2] ?? null),
      span: { documentId: doc.id, digest: doc.digest, page, line, start: 0, end: text.length, quote: text },
    }];
  }));
  if (!observations.length || observations.some((entry) => entry.date !== date)) return null;
  const supporting = observations.filter(({ span }) => span.documentId === linked.documentId && span.page === linked.page
    && span.line > linked.line && span.line - linked.line <= 2);
  return supporting.length ? { date, evidence: supporting.map(({ span }) => span) } : null;
}

function questionFor(finding: Finding, target: string) {
  if (finding.category === 'condition') return `Has the prerequisite for ${target} been satisfied?`;
  if (finding.category === 'cancellation') return `Which appointment does the cancellation apply to for ${target}?`;
  const field = fields[finding.category];
  return field ? `Can the care team confirm the ${field} for ${target}?` : `Which instruction should the family follow for ${target}?`;
}

export function projectCoordination(packet: Packet) {
  const tasks = packet.tasks.filter(({ workflowStatus }) => actionable.has(workflowStatus)).map((task) => {
    const date = calendarDate(task.date);
    const time = date && task.time && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(task.time) ? task.time : null;
    const deadline = explicitDeadline(task, packet.documents, date);
    return {
      id: task.id, kind: task.kind, description: task.description, date: deadline ? null : date,
      time: deadline ? null : time, deadline: deadline?.date ?? null,
      location: task.location, assignee: task.assignee, status: task.workflowStatus,
      evidence: evidenceSpans(packet.documents, [...task.evidence, ...(deadline?.evidence ?? [])]),
    };
  }).sort((a, b) => {
    const aDate = a.date ?? a.deadline ?? '9999-99-99';
    const bDate = b.date ?? b.deadline ?? '9999-99-99';
    return aDate.localeCompare(bDate) || (a.time ?? '24:00').localeCompare(b.time ?? '24:00');
  });

  const groups = new Map<string, { id: string; taskId: string | null; question: string; reasons: string[]; status: string; references: Evidence[] }>();
  for (const finding of packet.findings) {
    if (!unresolved.has(finding.type)) continue;
    const held = packet.tasks.filter(({ id, workflowStatus }) => finding.taskIds.includes(id) && workflowStatus === 'needs_clarification');
    if (!held.length && finding.taskIds.length) continue;
    const task = held[0];
    const key = `${finding.category}:${held.map(({ id }) => id).sort().join(',') || finding.evidence.map(({ digest, page, line }) => `${digest}:${page}:${line}`).join(',')}`;
    const existing = groups.get(key);
    if (existing) {
      existing.references.push(...finding.evidence);
      if (!existing.reasons.includes(finding.message)) existing.reasons.push(finding.message);
      continue;
    }
    const checked = held.length > 0 && held.every(({ clarifications }) => clarifications.some(({ reviews }) => reviews.length));
    const recorded = held.some(({ clarifications }) => clarifications.length);
    groups.set(key, {
      id: `question-${groups.size + 1}`, taskId: task?.id ?? null,
      question: questionFor(finding, task?.target ?? 'this source instruction'),
      reasons: [finding.message], status: checked ? 'Provenance reviewed · still on hold' : recorded ? 'Clarification recorded · still on hold' : 'Awaiting care team clarification',
      references: [...finding.evidence],
    });
  }
  return {
    tasks, questions: [...groups.values()].map(({ references, ...entry }) => ({ ...entry, evidence: evidenceSpans(packet.documents, references) })),
  };
}
