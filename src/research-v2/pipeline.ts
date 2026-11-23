import { createHash } from 'node:crypto';
import type { Candidate, DecisionRecord, DocumentInput, Evidence, Finding, IssueCategory, SourceDocument, TaskStatus, VerifiedTask } from '../contracts.ts';
import { parsePacket, resolveEvidence } from '../documents.ts';
import { calendarDate, dateSource, normalizeEntity, normalizePhone } from '../logistics.ts';
import { projectQwenResponse, qwenResponseSchema } from '../qwen-projection.ts';
import { anchorKey } from '../reconcile.ts';
import { fieldLabel, fieldName, materialFields, parseField, readActivity, readProhibition } from './interpret.ts';
import type { ActionProof, Facts, MaterialField } from './interpret.ts';

type ModelRow = ReturnType<typeof projectQwenResponse>[number];
type SourceField = { key: MaterialField; value: string | null; evidence: Evidence[] };
type Issue = Omit<Finding, 'taskIds'>;
type Activity = ReturnType<typeof readActivity>;
type ContextRow = Activity['rows'][number];
type Analysis = { proof: ActionProof; fields: SourceField[]; facts: Facts; issues: Issue[]; status: TaskStatus; proofEvidence: Evidence[];
  modelClaims: ModelRow[]; correctedFrom?: string };
type Notice = { type: 'cancel'; visitId: string; date: string | null; monthDay: string | null; evidence: Evidence }
  | { type: 'replace'; visitId: string; field: MaterialField; value: string | null; previousDate: string | null; evidence: Evidence };

export const researchEngine = 'logistics-evidence-v2-experimental';
const materialSet = new Set<MaterialField>(materialFields);
const dateExpression = new RegExp(`\\b${dateSource}\\b`, 'gi');
const hasId = /^(?:Visit|Booking|Reference)\s+([A-Z0-9]+(?:-[A-Z0-9]+)*)\s*[.:]+\s*/i;
const cancellationCue = /\b(?:cancel(?:led|ed)|called off|withdrawn|has been cancelled|is off)\b/i;
const replacementCue = /\b(?:correction|corrected|supersedes|replaces|replacement|rescheduled|amendment|revised)\b/i;
const conditionalCue = /\b(?:only if|if|unless|provided that|tentative|may|pending|when)\b/i;
const actionBoundary = /^(?:Visit\s+[A-Z0-9-]+[.:]|(?:print|bring|call|attend|schedule|book|collect|submit|return|email|pick up)\b)/i;
const contextCondition = /^(?:condition|prerequisite|subject to)\s*:\s*(.+)$/i;
const namedPhone = /^(?:Contact for )?(?<owner>[^:]{3,80}?)(?: (?:phone|telephone|tel))?\s*:\s*(?<phone>\(?\d{3}[) -]+\d{3}-\d{4})\.?$/i;
const contactHeading = /^(?:routing field|counter|office|desk|department|contact for)\s*:\s*(?<owner>.+)$/i;

function unique(evidence: Evidence[]) {
  return [...new Map(evidence.map((span) => [`${anchorKey(span)}:${span.start}:${span.end}`, span])).values()];
}

function issue(type: Issue['type'], code: Issue['code'], category: IssueCategory, message: string, evidence: Evidence[]): Issue {
  return { type, code, category, message, evidence: unique(evidence) };
}

function knownNotice(row: ContextRow): Notice | undefined {
  const identifier = hasId.exec(row.text);
  if (!identifier?.[1]) return;
  const visitId = identifier[1].toUpperCase();
  const statement = row.text.slice(identifier[0].length);
  const dates = [...statement.matchAll(dateExpression)].map((match) => calendarDate(match[0])).filter((value): value is string => value !== null);
  if (cancellationCue.test(statement) && !conditionalCue.test(statement) && !replacementCue.test(statement)) {
    const short = /\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})\b/i.exec(statement);
    const monthDay = !dates.length && short ? calendarDate(`${short[1]} ${Number(short[2])}, 2000`)?.slice(5) ?? null : null;
    return { type: 'cancel', visitId, date: dates[0] ?? null, monthDay, evidence: row.evidence };
  }
  if (!replacementCue.test(statement) || conditionalCue.test(statement)
    || !/^(?:correction|corrected|replacement|amendment|revised)\b|\b(?:rescheduled|supersedes|replaces)\b/i.test(statement)) return;
  const stripped = statement.replace(/^(?:correction|corrected|replacement|amendment|revised)\s*:\s*/i, '');
  const label = fieldLabel.exec(stripped)?.groups;
  if (label?.key) {
    const field = fieldName(label.key);
    return { type: 'replace', visitId, field, value: parseField(field, label.value ?? ''), previousDate: null, evidence: row.evidence };
  }
  if (dates.length === 1) return { type: 'replace', visitId, field: 'date', value: dates[0]!, previousDate: null, evidence: row.evidence };
  if (dates.length === 2 && /\breplaces\b/i.test(statement)) return { type: 'replace', visitId, field: 'date', value: dates[0]!, previousDate: dates[1]!, evidence: row.evidence };
  if (dates.length === 2 && /\bfrom\b.*\bto\b/i.test(statement)) return { type: 'replace', visitId, field: 'date', value: dates[1]!, previousDate: dates[0]!, evidence: row.evidence };
}

function rawField(row: ContextRow): SourceField | null {
  const match = fieldLabel.exec(row.text)?.groups;
  if (!match?.key) return null;
  const key = fieldName(match.key);
  return { key, value: parseField(key, match.value ?? ''), evidence: [row.evidence] };
}

const valueKey = (key: MaterialField, value: string | null) => key === 'phone' ? normalizePhone(value) : key === 'location' ? normalizeEntity(value) : value;

function proveFields(proof: ActionProof, activity: Activity, documents: SourceDocument[], context: Activity[], enforceCompleteness: boolean): Analysis {
  const document = documents.find(({ id }) => id === proof.anchor.documentId)!;
  const original = { ...proof.facts };
  const fields: SourceField[] = materialFields.flatMap((key) => original[key] ? [{ key, value: original[key], evidence: proof.actionEvidence }] : []);
  const required = new Set(proof.required);
  const unclear = new Set(proof.unclear);
  const conditions = [...proof.conditions];
  const conditionEvidence = [...proof.actionEvidence];
  const start = activity.rows.findIndex(({ evidence }) => anchorKey(evidence) === anchorKey(proof.anchor));
  const lastLine = Math.max(...proof.actionEvidence.map(({ line }) => line));
  let last = lastLine;

  for (const row of activity.rows.slice(start + 1, start + 8)) {
    if (row.line.line <= lastLine) continue;
    if (row.line.page !== proof.anchor.page || row.line.line - last > (document.format === 'pdf' ? 2 : 1) || knownNotice(row) || actionBoundary.test(row.text)) break;
    const condition = contextCondition.exec(row.text)?.[1];
    const bookingPhone = proof.kind === 'schedule' && last === lastLine ? /^(?:Reach|Call|Phone) (?:the )?(?<owner>[\p{L} '&-]+?) at (?<value>[\d()-]+(?: [\d-]+)?)\.?$/iu.exec(row.text)?.groups : null;
    const bookingOwner = normalizeEntity(proof.target).replace(/ (?:follow[ -]up|appointment)$/, '');
    const field = rawField(row) ?? (bookingPhone?.owner && bookingPhone.value && (normalizeEntity(bookingPhone.owner) === bookingOwner
      || (normalizeEntity(bookingPhone.owner) === 'intake desk' && /\bintake\b/.test(bookingOwner)))
      ? { key: 'phone' as const, value: parseField('phone', bookingPhone.value), evidence: [row.evidence] } : null);
    if (condition) { conditions.push(condition); conditionEvidence.push(row.evidence); }
    else if (field && !hasId.test(row.text) && (field.key !== 'phone' || proof.kind === 'schedule' || proof.kind === 'call_equipment')) fields.push(field);
    else break;
    last = row.line.line;
  }
  for (const other of context) {
    for (const [index, row] of other.rows.entries()) {
      if (other.retired.has(`${row.line.page}:${row.line.line}`)) continue;
      const id = hasId.exec(row.text)?.[1]?.toUpperCase();
      if (id && id === proof.visitId && !knownNotice(row)) {
        const field = rawField(row);
        if (field) fields.push(field);
      }
      if (proof.kind !== 'call_equipment' && proof.kind !== 'schedule') continue;
      const contact = namedPhone.exec(row.text)?.groups;
      if (contact?.owner && normalizeEntity(contact.owner.replace(/ (?:phone|telephone|tel)$/i, '')) === normalizeEntity(proof.target)) {
        fields.push({ key: 'phone', value: parseField('phone', contact.phone ?? ''), evidence: [row.evidence] });
      }
      const header = contactHeading.exec(row.text)?.groups?.owner;
      const next = other.rows[index + 1];
      if (header && next && normalizeEntity(header) === normalizeEntity(proof.target) && next.line.page === row.line.page && next.line.line - row.line.line <= 2) {
        const field = rawField(next);
        if (field?.key === 'phone') fields.push({ ...field, evidence: [row.evidence, ...field.evidence] });
      }
    }
  }

  const facts: Facts = { ...original };
  const issues: Issue[] = [];
  for (const key of materialFields) {
    const options = fields.filter((field) => field.key === key);
    if (options.length) required.add(key);
    const supported = options.filter(({ value }) => value !== null);
    const evidence = [...proof.actionEvidence, ...options.flatMap((field) => field.evidence)];
    if (new Set(supported.map(({ value }) => valueKey(key, value))).size > 1) {
      facts[key] = original[key];
      issues.push(issue('contradiction', 'incompatible_instructions', key, `Confirm the competing ${key} values with the care team.`, evidence));
    } else if (enforceCompleteness && (unclear.has(key) || (options.some(({ value }) => value === null) && supported.length))) {
      facts[key] = supported[0]?.value ?? null;
      issues.push(issue('ambiguity', 'unclear_detail', key, `Confirm the source’s ${key} constraint with the care team.`, evidence));
    } else {
      facts[key] = supported[0]?.value ?? null;
      if (enforceCompleteness && required.has(key) && !facts[key]) issues.push(issue('missing_detail', 'missing_detail', key, `Confirm the ${key} before approving this task.`, evidence));
    }
  }
  if (conditions.length) issues.push(issue('ambiguity', 'unresolved_condition', 'condition', 'Confirm whether the source prerequisite applies.', conditionEvidence));
  return { proof: { ...proof, conditions }, fields, facts, issues, status: issues.length ? 'needs_clarification' : 'ready_for_review',
    proofEvidence: unique([...proof.actionEvidence, ...fields.filter(({ value }) => value !== null).flatMap(({ evidence }) => evidence), ...conditionEvidence]), modelClaims: [] };
}

function addIssue(analysis: Analysis, entry: Issue) {
  analysis.issues.push(entry);
  if (analysis.status === 'ready_for_review') analysis.status = 'needs_clarification';
}

function attachUnresolvedTiming(rows: Analysis[], activity: Activity[]) {
  const cited = new Set(rows.flatMap(({ fields }) => fields.filter(({ key }) => key === 'time').flatMap(({ evidence }) => evidence.map(anchorKey))));
  for (const document of activity) {
    for (const row of document.rows) {
      if (document.retired.has(`${row.line.page}:${row.line.line}`) || cited.has(anchorKey(row.evidence)) || rawField(row)?.key !== 'time' || knownNotice(row)) continue;
      const id = hasId.exec(row.text)?.[1]?.toUpperCase();
      for (const item of rows.filter(({ proof }) => proof.kind === 'attend' && (id ? proof.visitId === id : proof.anchor.documentId === row.evidence.documentId || !document.proofs.length))) {
        addIssue(item, issue('ambiguity', 'unclear_detail', 'time', 'Confirm which visit the unlinked time belongs to.', [item.proof.anchor, row.evidence]));
      }
    }
  }
}

function applyProhibitions(rows: Analysis[], activity: Activity[]) {
  for (const document of activity) {
    for (const row of document.rows) {
      if (document.retired.has(`${row.line.page}:${row.line.line}`)) continue;
      for (const prohibition of readProhibition(row)) {
        for (const item of rows) {
          const { proof, facts } = item;
          if (proof.kind !== prohibition.kind || normalizeEntity(proof.target) !== normalizeEntity(prohibition.target)
            || (prohibition.visitId && prohibition.visitId !== proof.visitId)
            || materialFields.some((key) => prohibition.facts[key] && valueKey(key, prohibition.facts[key]) !== valueKey(key, facts[key]))) continue;
          if (prohibition.conditions.length || (proof.kind === 'attend' && !prohibition.facts.date && !prohibition.visitId)) {
            addIssue(item, issue('ambiguity', 'unresolved_condition', 'condition', 'Confirm the linked prohibition before assignment.', [proof.anchor, row.evidence]));
          } else {
            item.status = 'cancelled';
            item.issues.push(issue('cancellation', 'explicit_cancellation', 'cancellation', 'The source explicitly prohibits this instruction.', [proof.anchor, row.evidence]));
          }
        }
      }
    }
  }
}

function applyScope(rows: Analysis[], notices: Notice[], enforceCompleteness: boolean) {
  const revisions: Analysis[] = [];
  const group = new Map<string, Notice[]>();
  for (const notice of notices) group.set(notice.visitId, [...(group.get(notice.visitId) ?? []), notice]);
  for (const [visitId, entries] of group) {
    const related = rows.filter(({ proof }) => proof.visitId === visitId && (proof.kind === 'attend' || proof.kind === 'schedule'));
    for (const notice of entries.filter((item) => item.type === 'cancel')) {
      const matching = related.filter(({ facts }) => notice.date ? facts.date === notice.date : notice.monthDay ? facts.date?.slice(5) === notice.monthDay : true);
      if (!notice.date && !notice.monthDay && new Set(matching.map(({ facts }) => facts.date)).size > 1) {
        for (const item of matching) addIssue(item, issue('ambiguity', 'uncertain_precedence', 'authority', 'Confirm which dated occurrence the notice cancels.', [item.proof.anchor, notice.evidence]));
        continue;
      }
      for (const item of matching) {
        item.status = 'cancelled';
        item.issues.push(issue('cancellation', 'explicit_cancellation', 'cancellation', 'The source explicitly cancels this visit occurrence.', [item.proof.anchor, notice.evidence]));
      }
    }
    const replacements = entries.filter((item) => item.type === 'replace');
    if (!replacements.length) continue;
    const active = related.filter(({ status }) => status !== 'cancelled');
    // A date-only correction may name the old occurrence explicitly. More than one
    // eligible interpretation or authority directive is held for source clarification.
    const notice = replacements[0]!;
    const eligible = active.filter(({ facts }) => !notice.previousDate || facts.date === notice.previousDate);
    if (replacements.length !== 1 || eligible.length !== 1 || !notice.value) {
      for (const item of active) addIssue(item, issue('ambiguity', 'uncertain_precedence', 'authority', 'Confirm the scope of the replacement notice.', [item.proof.anchor, ...replacements.map(({ evidence }) => evidence)]));
      continue;
    }
    const prior = eligible[0]!;
    if (valueKey(notice.field, prior.facts[notice.field]) === valueKey(notice.field, notice.value)) continue;
    const facts = { ...prior.facts, [notice.field]: notice.value };
    const fields = [...prior.fields.filter(({ key }) => key !== notice.field), { key: notice.field, value: notice.value, evidence: [notice.evidence] }];
    const inherited = prior.issues.filter(({ category }) => category !== notice.field);
    if (enforceCompleteness && prior.proof.kind === 'attend' && !facts.date && !inherited.some(({ category }) => category === 'date')) {
      inherited.push(issue('missing_detail', 'missing_detail', 'date', 'Confirm the date of the replacement visit.', [notice.evidence, prior.proof.anchor]));
    }
    revisions.push({ proof: { ...prior.proof, anchor: notice.evidence, original: `${prior.proof.target} · ${notice.evidence.quote}`, discovery: 'rules' },
      facts, fields, issues: inherited, status: inherited.length ? 'needs_clarification' : 'ready_for_review', modelClaims: [], correctedFrom: anchorKey(prior.proof.anchor),
      proofEvidence: unique([notice.evidence, ...prior.proof.actionEvidence, ...fields.filter(({ value }) => value !== null).flatMap(({ evidence }) => evidence)]) });
    prior.status = 'superseded';
    prior.issues.push(issue('supersession', 'explicit_supersession', 'supersession', `The source explicitly replaces this visit’s ${notice.field}.`, [prior.proof.anchor, notice.evidence]));
  }
  return [...rows, ...revisions];
}

function reconcile(rows: Analysis[]) {
  const active = rows.filter(({ status }) => status !== 'cancelled' && status !== 'superseded');
  for (const [index, first] of active.entries()) {
    for (const second of active.slice(index + 1)) {
      const a = first.proof, b = second.proof;
      if (a.kind !== b.kind || (a.visitId && b.visitId && a.visitId !== b.visitId)) continue;
      const sameVisit = Boolean(a.visitId && a.visitId === b.visitId);
      if (!sameVisit && normalizeEntity(a.target) !== normalizeEntity(b.target)) continue;
      const canConflict = sameVisit || a.kind === 'attend' || a.kind === 'call_equipment' || a.kind === 'pick_up';
      if (!canConflict) continue;
      for (const key of materialFields) {
        if (!(first.facts[key] && second.facts[key]) || valueKey(key, first.facts[key]) === valueKey(key, second.facts[key])) continue;
        const tag = sameVisit || a.kind === 'call_equipment' ? 'contradiction' : 'ambiguity';
        const entry = issue(tag, tag === 'contradiction' ? 'incompatible_instructions' : 'uncertain_identity', key,
          `Confirm which ${key} applies to the instruction.`, [...first.proofEvidence, ...second.proofEvidence]);
        addIssue(first, entry); addIssue(second, entry);
      }
      if (first.proof.conditions.join('\n') !== second.proof.conditions.join('\n') && (a.kind !== 'attend' || sameVisit)) {
        const condition = issue('ambiguity', 'unresolved_condition', 'condition', 'Confirm which prerequisite applies.', [...first.proofEvidence, ...second.proofEvidence]);
        addIssue(first, condition); addIssue(second, condition);
      }
    }
  }
}

function checkedModelClaim(row: ModelRow, analyses: Analysis[], documents: SourceDocument[]) {
  const { verifiedCandidate: candidate, rawTask } = row;
  const original = resolveEvidence(documents, candidate.evidence);
  if (!original || candidate.evidence.start !== 0 || candidate.evidence.end !== original.text.length) return { validity: 'invalid_citation' as const };
  const target = normalizeEntity(rawTask.target).replace(/^(?:a )?(follow[ -]up|appointment) (?:with|at) (.+)$/i, '$2 $1');
  const analysis = analyses.find(({ proof }) => {
    if (proof.kind !== candidate.kind || anchorKey(proof.anchor) !== anchorKey(candidate.evidence)) return false;
    const sourceTarget = normalizeEntity(proof.target);
    return sourceTarget === target || ((proof.kind === 'schedule' || proof.kind === 'attend') && sourceTarget.replace(/ (?:follow[ -]up|appointment)$/, '') === target);
  });
  if (!analysis) return { validity: 'unsupported_action' as const };
  const proposedDate = candidate.date === null ? null : calendarDate(candidate.date);
  const proposedPhone = normalizePhone(candidate.phone);
  const disputed: 'date' | 'phone' | null = candidate.date !== null && (!proposedDate || !analysis.fields.some(({ key, value }) => key === 'date' && value === proposedDate)) ? 'date'
    : candidate.phone !== null && !analysis.fields.some(({ key, value }) => key === 'phone' && normalizePhone(value) === proposedPhone) ? 'phone' : null;
  return { analysis, disputed, validity: disputed ? 'unsupported_field' as const : 'supported' as const };
}

export function evaluateResearchV2(documents: SourceDocument[], options: { qwenRaw?: string; enforceCompleteness?: boolean } = {}) {
  const enforceCompleteness = options.enforceCompleteness ?? true;
  const activity = documents.map(readActivity);
  const analyses = activity.flatMap((item) => item.proofs.map((proof) => proveFields(proof, item, documents, activity, enforceCompleteness)));
  if (enforceCompleteness) attachUnresolvedTiming(analyses, activity);
  applyProhibitions(analyses, activity);
  const notices = activity.flatMap((item) => item.rows.flatMap((row) => item.retired.has(`${row.line.page}:${row.line.line}`) ? [] : knownNotice(row) ?? []));
  const rejected: Array<{ candidate: Candidate; validity: DecisionRecord['evidenceValidity'] }> = [];
  if (options.qwenRaw !== undefined) {
    const proposals = projectQwenResponse(documents, qwenResponseSchema.parse(JSON.parse(options.qwenRaw)));
    for (const row of proposals) {
      const result = checkedModelClaim(row, analyses, documents);
      if (result.analysis && result.validity === 'supported') result.analysis.modelClaims.push(row);
      else {
        rejected.push({ candidate: row.verifiedCandidate, validity: result.validity });
        if (result.analysis && result.disputed) addIssue(result.analysis, issue('unsupported_field', 'unsupported_field', result.disputed,
          'Confirm the proposed field that disagrees with the source.', [result.analysis.proof.anchor]));
      }
    }
  }
  const all = applyScope(analyses, notices, enforceCompleteness);
  reconcile(all);
  const selected = all.filter(({ proof, modelClaims, correctedFrom }) => proof.discovery === 'rules' || modelClaims.length || correctedFrom);
  const candidates: Candidate[] = [];
  const tasks = new Map<string, VerifiedTask>();
  const findings = new Map<string, Finding>();
  const decisions: DecisionRecord[] = [];
  const factProofs: Array<{ taskId: string; action: Evidence[]; fields: SourceField[]; contributors: string[] }> = [];

  for (const item of selected) {
    const { proof, facts, proofEvidence, status, issues } = item;
    const key = JSON.stringify([proof.kind, normalizeEntity(proof.target), proof.visitId, facts, status, proof.conditions]);
    const id = createHash('sha256').update(key).digest('hex').slice(0, 20);
    const previous = tasks.get(id);
    const appropriate = unique(proofEvidence).filter((citation) => resolveEvidence(documents, citation));
    if (appropriate.length !== unique(proofEvidence).length || !appropriate.length) throw new Error('Invalid internal source evidence.');
    if (previous) previous.evidence = unique([...previous.evidence, ...appropriate]);
    else tasks.set(id, { id, kind: proof.kind, target: proof.target, visitId: proof.visitId, ...facts, evidence: appropriate, status,
      description: proof.original });
    const candidateIndex = candidates.length;
    candidates.push({ kind: proof.kind, evidence: proof.anchor, date: facts.date, phone: facts.phone });
    factProofs.push({ taskId: id, action: proof.actionEvidence, fields: item.fields, contributors: [proof.discovery === 'rules' ? 'rules' : null,
      item.modelClaims.length ? 'qwen' : null, item.correctedFrom ? 'scoped_replacement' : null].filter((value): value is string => value !== null) });
    for (const finding of issues) {
      const evidenceKey = JSON.stringify([finding.type, finding.category, finding.evidence.map(anchorKey).sort()]);
      const existing = findings.get(evidenceKey);
      if (existing) existing.taskIds = [...new Set([...existing.taskIds, id])];
      else findings.set(evidenceKey, { ...finding, taskIds: [id] });
    }
    decisions.push({ candidateIndex, kind: proof.kind, proposedAction: proof.original, proposedFields: { date: facts.date, phone: facts.phone }, taskId: id, status,
      extractionConfidence: null, evidenceValidity: 'supported', supportingEvidence: appropriate, conflictingEvidence: unique(issues.flatMap(({ evidence }) => evidence)),
      supersessionEvidence: unique(issues.filter(({ type }) => type === 'supersession').flatMap(({ evidence }) => evidence)),
      reasonCodes: issues.length ? [...new Set(issues.map(({ code }) => code))] : ['source_supported'], conditions: proof.conditions,
      missingInformation: [...new Set(issues.filter(({ type }) => type === 'missing_detail').map(({ category }) => category))],
      reviewerChecks: issues.length ? [...new Set(issues.map(({ message }) => message))] : ['Compare the action and material details with the linked source before approval.'],
    });
  }
  for (const { candidate, validity } of rejected) {
    const candidateIndex = candidates.push(candidate) - 1;
    const reason = validity === 'invalid_citation' ? 'invalid_citation' : validity === 'unsupported_field' ? 'unsupported_field' : 'unrelated_action';
    decisions.push({ candidateIndex, kind: candidate.kind, proposedAction: candidate.evidence.quote, proposedFields: { date: candidate.date, phone: candidate.phone },
      taskId: null, status: 'rejected', evidenceValidity: validity, extractionConfidence: null, supportingEvidence: [], conflictingEvidence: [],
      supersessionEvidence: [], reasonCodes: [reason], missingInformation: [], conditions: [], reviewerChecks: ['The proposal lacks a complete source-backed action or field.'],
    });
  }
  for (const { proof, facts, status, fields } of selected) {
    if (status !== 'ready_for_review') continue;
    for (const key of materialSet) {
      if (facts[key] && !fields.some((field) => field.key === key && field.value === facts[key] && field.evidence.length > 0)) {
        throw new Error(`Unsupported ${key} cannot enter ${proof.kind} review.`);
      }
    }
  }
  return { model: options.qwenRaw === undefined ? researchEngine : `${researchEngine}-qwen`, documents, candidates, tasks: [...tasks.values()], findings: [...findings.values()], decisions, factProofs };
}

export async function extractResearchPacket(inputs: DocumentInput[]) {
  return evaluateResearchV2(await parsePacket(inputs));
}
