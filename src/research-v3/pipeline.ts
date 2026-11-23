import { createHash } from 'node:crypto';
import type { Candidate, DecisionRecord, DocumentInput, Evidence, Finding, IssueCategory, SourceDocument, VerifiedTask } from '../contracts.ts';
import { parsePacket, resolveEvidence } from '../documents.ts';
import { calendarDate, normalizePhone } from '../logistics.ts';
import { materialFields } from '../research-v2/interpret.ts';
import type { MaterialField } from '../research-v2/interpret.ts';
import { evaluateResearchV2 } from '../research-v2/pipeline.ts';
import { cancellationStatement, canonicalName, collectContext, distinctEvidence, fieldStatement, isUnspecified, lineKey, prerequisiteKeys, prerequisiteStatements, revisionStatement, unclearAuthorityStatement } from './context.ts';
import type { Cancellation, ContextLine, Revision, ScopedField } from './context.ts';

export const researchV3 = 'packet-context-v3-experimental';
export type ContextReason = 'missing_required_field' | 'conflicting_destinations' | 'unresolved_cancellation_target' | 'pending_prerequisite' | 'contradictory_date_or_time'
  | 'unsupported_action' | 'insufficient_source_grounding' | 'ambiguous_authority' | 'conflicting_contacts' | 'ambiguous_material_field'
  | 'confirmed_prerequisite' | 'explicit_cancellation' | 'explicit_supersession';

type ContextNote = Omit<Finding, 'taskIds'> & { reason?: ContextReason };
type MaterialProof = { field: MaterialField; value: string | null; evidence: Evidence[] };
type State = {
  task: VerifiedTask; anchor: Evidence; action: Evidence[]; scope: string[]; scopeEvidence: Evidence[];
  material: MaterialProof[]; notes: ContextNote[]; satisfied: Evidence[]; conditions: string[]; indices: number[]; inherited: boolean;
};

const live = ({ task }: State) => task.status === 'ready_for_review' || task.status === 'needs_clarification';
const appointment = ({ task }: State) => task.kind === 'attend' || task.kind === 'schedule';
const equivalence = (key: MaterialField, value: string | null) => value === null ? null : key === 'phone' ? normalizePhone(value)
  : key === 'location' ? canonicalName(value) : key === 'date' ? calendarDate(value) : value;
const encompasses = (left: string[], right: string[]) => left.some((id) => right.includes(id));
const distinctScopes = (a: State, b: State) => a.scope.length && b.scope.length && !encompasses(a.scope, b.scope);
const matchesOwner = (state: State, owner: string) => {
  const name = canonicalName(state.task.target);
  return name === owner || (appointment(state) && name.replace(/ (?:appointment|follow[ -]up|visit)$/, '') === owner);
};
const scopeProof = (row: ContextLine) => [row.evidence, ...row.scopeEvidence];

function note(reason: ContextReason, type: Finding['type'], code: Finding['code'], category: IssueCategory, message: string, evidence: Evidence[]): ContextNote {
  return { reason, type, code, category, message, evidence: distinctEvidence(evidence) };
}

function attach(item: State, entry: ContextNote) {
  item.notes.push(entry);
  if (live(item)) item.task.status = 'needs_clarification';
}

function refresh(item: State) {
  if (live(item)) item.task.status = item.notes.length ? 'needs_clarification' : 'ready_for_review';
}

function scopedTo(state: State, row: ContextLine, owner?: string | null) {
  if (row.refs.length) return row.refs.length === 1 && encompasses(state.scope, row.refs) && (!owner || matchesOwner(state, owner));
  return Boolean(owner && matchesOwner(state, owner));
}

function connectMaterial(state: State, rows: ContextLine[], observed: ScopedField[], document: SourceDocument) {
  const actionLines = new Set(state.action.map(lineKey));
  const samePage = (row: ContextLine) => row.evidence.digest === state.anchor.digest && row.evidence.page === state.anchor.page;
  const lastAction = Math.max(state.anchor.line, ...state.action.filter(({ digest, page }) => digest === state.anchor.digest && page === state.anchor.page).map(({ line }) => line));
  const byLine = new Map(observed.map((entry) => [lineKey(entry.source.evidence), entry]));
  const attached = new Set<string>();
  let last = lastAction;
  const candidates = rows.filter((row) => samePage(row) && row.evidence.line > lastAction);
  for (const row of candidates) {
    if (row.evidence.line - last > (document.format === 'pdf' ? 2 : 1)) break;
    const field = byLine.get(lineKey(row.evidence));
    if (!field || field.owner || (row.rawRefs.length > 0 && !scopedTo(state, row))) break;
    if ((field.field === 'phone' && state.task.kind !== 'call_equipment' && state.task.kind !== 'schedule')
      || ((field.field === 'date' || field.field === 'time') && state.task.kind === 'call_equipment')) break;
    attached.add(lineKey(row.evidence));
    last = row.evidence.line;
  }
  const applies = observed.filter(({ source, owner, field }) => attached.has(lineKey(source.evidence)) || (scopedTo(state, source, owner)
    && (field !== 'phone' || ['call_equipment', 'schedule', 'attend'].includes(state.task.kind))));
  const carry = state.material.map((entry) => ({ ...entry, value: isUnspecified(entry.value) ? null : entry.value }));
  for (const observation of applies) {
    if (!carry.some(({ field, evidence }) => field === observation.field && evidence.some((span) => lineKey(span) === lineKey(observation.source.evidence)))) {
      carry.push({ field: observation.field, value: observation.value, evidence: scopeProof(observation.source) });
    }
  }
  for (const key of materialFields) {
    const facts = carry.filter(({ field }) => field === key);
    const values = [...new Map(facts.filter(({ value }) => value !== null).map((fact) => [equivalence(key, fact.value), fact])).values()];
    const proof = distinctEvidence([...state.action, ...state.scopeEvidence, ...facts.flatMap(({ evidence }) => evidence)]);
    const requirement = (state.task.kind === 'attend' && key === 'date') || (state.task.kind === 'call_equipment' && key === 'phone') || (state.task.kind === 'pick_up' && key === 'location');
    const previous = state.task[key];
    if (values.length > 1) {
      attach(state, conflictNote(key, proof));
    } else if (values.length === 1 && facts.some(({ value }) => value === null)) {
      attach(state, note('ambiguous_material_field', 'ambiguity', 'unclear_detail', key, `Confirm the ${key} because one linked source leaves it unresolved.`, proof));
    } else if ((facts.length || requirement || previous) && !values.length) {
      state.task[key] = null;
      const missing = note('missing_required_field', 'missing_detail', 'missing_detail', key, `Confirm the ${key} before approving this task.`, proof);
      const old = state.notes.some(({ category, type }) => category === key && (type === 'ambiguity' || type === 'contradiction'));
      if (old && !facts.some(({ value, evidence }) => value === null && evidence.some((span) => !actionLines.has(lineKey(span))))) continue;
      state.notes = state.notes.filter(({ category, type }) => category !== key || type !== 'missing_detail');
      attach(state, missing);
    } else if (values[0]?.value) {
      state.task[key] = values[0].value;
      const evidence = facts.filter(({ value }) => equivalence(key, value) === equivalence(key, state.task[key])).flatMap((fact) => fact.evidence);
      state.task.evidence = distinctEvidence([...state.task.evidence, ...evidence]);
      // Resolve prior missing values only where the same scope has a supported replacement field.
      state.notes = state.notes.filter(({ category, type }) => category !== key || type !== 'missing_detail');
    }
  }
  state.material = carry;
  refresh(state);
}

function conflictNote(key: MaterialField, evidence: Evidence[]): ContextNote {
  const reason = key === 'location' ? 'conflicting_destinations' : key === 'phone' ? 'conflicting_contacts' : 'contradictory_date_or_time';
  return note(reason, 'contradiction', 'incompatible_instructions', key, `Confirm which ${key === 'location' ? 'destination' : key} applies. The linked sources disagree.`, evidence);
}

function applyCancellations(items: State[], cancellations: Cancellation[]) {
  for (const { source, name, dates, monthDays, time, definite } of cancellations) {
    const possible = items.filter((item) => (live(item) || item.task.status === 'cancelled') && appointment(item)
      && (!source.refs.length || encompasses(item.scope, source.refs)) && (!name || matchesOwner(item, name))
      && (!dates.length || !item.task.date || dates.includes(calendarDate(item.task.date) ?? ''))
      && (!monthDays.length || !item.task.date || monthDays.includes(calendarDate(item.task.date)?.slice(5) ?? ''))
      && (!time || !item.task.time || time === item.task.time));
    const identity = new Set(possible.map(({ task, scope }) => JSON.stringify([task.kind, canonicalName(task.target), [...scope].sort(), task.date, task.time, canonicalName(task.location ?? '')])));
    const allSpecifiedFieldsMatch = possible.every(({ task }) => (!dates.length && !monthDays.length || Boolean(task.date)) && (!time || Boolean(task.time)));
    const unambiguous = Boolean((name || source.refs.length) && source.refs.length <= 1 && definite && (dates.length + monthDays.length <= 1) && allSpecifiedFieldsMatch && identity.size === 1);
    for (const item of possible) {
      const evidence = [...item.action, ...item.scopeEvidence, ...scopeProof(source)];
      if (unambiguous) {
        item.task.status = 'cancelled';
        item.notes = item.notes.filter(({ type, category }) => type !== 'cancellation' && category !== 'authority');
        item.notes.push(note('explicit_cancellation', 'cancellation', 'explicit_cancellation', 'cancellation', 'The linked cancellation identifies this appointment occurrence.', evidence));
      } else {
        item.task.status = 'needs_clarification';
        item.notes = item.notes.filter(({ type }) => type !== 'cancellation');
        attach(item, note('unresolved_cancellation_target', 'ambiguity', 'uncertain_precedence', 'authority', 'Confirm which appointment the cancellation refers to before approving it.', evidence));
      }
    }
  }
}

function applyRevisions(items: State[], revisions: Revision[]) {
  const additions: State[] = [];
  for (const revision of revisions) {
    const { source, field, value, oldValue, owner, definite } = revision;
    const eligible = items.filter((item) => scopedTo(item, source, owner));
    const active = eligible.filter(live);
    const relevant = revisions.filter((peer) => peer.field === field && active.some((item) => scopedTo(item, peer.source, peer.owner)));
    const priorSet = active.filter(({ task }) => oldValue ? equivalence(field, task[field]) === equivalence(field, oldValue) : equivalence(field, task[field]) !== equivalence(field, value));
    const explicitlyCurrent = active.filter(({ task }) => value !== null && equivalence(field, task[field]) === equivalence(field, value));
    const competing = new Set(relevant.map((peer) => equivalence(field, peer.value))).size > 1;
    const distinct = new Set(priorSet.map(({ task }) => JSON.stringify([task.kind, task.target, task.visitId, task.date, task.time, task.phone, task.location])));
    const changeIsScoped = definite && value !== null && !competing && distinct.size === 1 && (oldValue !== null || !explicitlyCurrent.length) && (source.refs.length || owner);
    if (!changeIsScoped) {
      const alreadyApplied = !competing && definite && value !== null && !priorSet.length && explicitlyCurrent.length === 1;
      if (alreadyApplied) continue;
      for (const item of active) {
        attach(item, note('ambiguous_authority', 'ambiguity', 'uncertain_precedence', 'authority', 'Confirm which source supersedes the current instruction.',
          [...item.action, ...item.scopeEvidence, ...scopeProof(source), ...relevant.flatMap((row) => scopeProof(row.source))]));
      }
      continue;
    }
    const earliest = priorSet[0]!;
    if (earliest.notes.some(({ reason, category }) => reason === 'unresolved_cancellation_target' || category === 'cancellation')) continue;
    const evidence = distinctEvidence([...scopeProof(source), ...earliest.action, ...earliest.scopeEvidence,
      ...earliest.material.filter((entry) => entry.field !== field && entry.value !== null).flatMap((entry) => entry.evidence)]);
    const token = createHash('sha256').update(JSON.stringify([earliest.task.id, field, value, source.evidence.digest, source.evidence.line])).digest('hex').slice(0, 20);
    const notes = earliest.notes.filter((entry) => entry.category !== field || entry.type === 'unsupported_field');
    for (const item of priorSet) {
      item.task.status = 'superseded';
      item.notes.push(note('explicit_supersession', 'supersession', 'explicit_supersession', 'supersession', `The source explicitly replaces this ${field}.`, [...item.action, ...item.scopeEvidence, ...scopeProof(source)]));
    }
    if (!explicitlyCurrent.length) {
      additions.push({ ...earliest, anchor: source.evidence, action: distinctEvidence([source.evidence, ...earliest.action]), indices: [], inherited: true,
        material: [...earliest.material.filter((entry) => entry.field !== field), { field, value, evidence: scopeProof(source) }], notes,
        task: { ...earliest.task, id: token, [field]: value, description: `${earliest.task.target} · ${source.evidence.quote}`, evidence, status: notes.length ? 'needs_clarification' : 'ready_for_review' } });
    } else {
      for (const item of explicitlyCurrent) item.task.evidence = distinctEvidence([...item.task.evidence, ...scopeProof(source)]);
    }
  }
  return [...items, ...additions];
}

function attachPrerequisites(items: State[], rows: ContextLine[]) {
  const facts = rows.flatMap(prerequisiteStatements);
  for (const item of items.filter(live)) {
    const matching = facts.filter(({ source }) => scopedTo(item, source));
    const required = new Set([...item.conditions.flatMap(prerequisiteKeys), ...matching.filter(({ state }) => state !== 'satisfied').map(({ key }) => key)]);
    const resolvedEvidence: Evidence[] = [];
    const exactKeyInEveryCondition = item.conditions.every((condition) => {
      const keys = prerequisiteKeys(condition);
      // An independent satisfaction statement cannot discharge unrelated or grouped clauses.
      return keys.length === 1 && !/\b(?:and|or|either|unless|without|not)\b/i.test(condition);
    });
    const hasScopedSource = matching.length > 0;
    for (const key of required) {
      const group = matching.filter((fact) => fact.key === key);
      const pending = group.some(({ state }) => state === 'pending');
      const confirmation = group.filter(({ state }) => state === 'satisfied');
      const contextEvidence = group.flatMap(({ source }) => scopeProof(source));
      if (pending || !confirmation.length || !exactKeyInEveryCondition) {
        const evidence = [...item.action, ...item.scopeEvidence, ...contextEvidence];
        if (!hasScopedSource && item.notes.some(({ category }) => category === 'condition')) continue;
        attach(item, note('pending_prerequisite', 'ambiguity', 'unresolved_condition', 'condition', `Confirm whether the ${key} has been completed before approving this task.`, evidence));
      } else resolvedEvidence.push(...contextEvidence);
    }
    const canClear = required.size > 0 && resolvedEvidence.length > 0 && !item.notes.some(({ reason }) => reason === 'pending_prerequisite');
    if (!canClear) continue;
    item.notes = item.notes.filter(({ category, type }) => type !== 'ambiguity' || category !== 'condition');
    item.satisfied = distinctEvidence([...item.scopeEvidence, ...resolvedEvidence]);
    item.task.evidence = distinctEvidence([...item.task.evidence, ...item.satisfied]);
    refresh(item);
  }
}

function flagUnlinkedContext(items: State[], context: ContextLine[], fields: ScopedField[]) {
  const bound = new Set(items.flatMap(({ material }) => material.flatMap(({ evidence }) => evidence.map(lineKey))));
  const possibleAuthority = context.filter(unclearAuthorityStatement);
  for (const item of items.filter(live)) {
    for (const source of possibleAuthority) {
      if (!encompasses(item.scope, source.refs) || item.task.evidence.some((span) => lineKey(span) === lineKey(source.evidence))) continue;
      attach(item, note('ambiguous_authority', 'ambiguity', 'uncertain_precedence', 'authority', 'A linked update leaves the current instruction unclear. Confirm which source applies.', [...item.action, ...scopeProof(source)]));
    }
    if (!appointment(item)) continue;
    for (const { field, owner, source } of fields) {
      if (bound.has(lineKey(source.evidence)) || owner || source.refs.length || !['date', 'time'].includes(field)
        || !/\b(?:appointment|reporting|check-in|arrival|slot)\s+(?:date|time)\b/i.test(source.text)) continue;
      attach(item, note('ambiguous_material_field', 'ambiguity', 'unclear_detail', field, `Confirm which appointment the unlinked ${field} belongs to.`, [...item.action, ...scopeProof(source)]));
    }
  }
}

function classifyNote(entry: ContextNote): ContextReason | undefined {
  if (entry.reason) return entry.reason;
  if (entry.type === 'missing_detail') return 'missing_required_field';
  if (entry.type === 'contradiction') return entry.category === 'location' ? 'conflicting_destinations' : entry.category === 'phone' ? 'conflicting_contacts' : 'contradictory_date_or_time';
  if (entry.type === 'unsupported_action') return 'unsupported_action';
  if (entry.type === 'unsupported_field' || entry.type === 'invalid_evidence') return 'insufficient_source_grounding';
  if (entry.type === 'cancellation') return 'explicit_cancellation';
  if (entry.type === 'supersession') return 'explicit_supersession';
  if (entry.category === 'condition') return 'pending_prerequisite';
  if (entry.category === 'authority') return 'ambiguous_authority';
  return 'ambiguous_material_field';
}

function compareDestinationsAndTiming(items: State[]) {
  const active = items.filter(live);
  for (const [index, left] of active.entries()) {
    for (const right of active.slice(index + 1)) {
      if (left.task.kind !== right.task.kind || distinctScopes(left, right) || !matchesOwner(left, canonicalName(right.task.target))) continue;
      const scoped = encompasses(left.scope, right.scope);
      const fields: MaterialField[] = left.task.kind === 'submit' ? ['location'] : scoped && appointment(left) ? ['date', 'time', 'location', 'phone']
        : left.task.kind === 'call_equipment' ? ['phone'] : [];
      for (const field of fields) {
        const a = equivalence(field, left.task[field]), b = equivalence(field, right.task[field]);
        if (!a || !b || a === b) continue;
        const material = [...left.material, ...right.material].filter((entry) => entry.field === field).flatMap(({ evidence }) => evidence);
        const evidence = distinctEvidence([...left.action, ...right.action, ...left.scopeEvidence, ...right.scopeEvidence, ...material]);
        const finding = conflictNote(field, evidence);
        for (const item of [left, right]) {
          item.notes = item.notes.filter((existing) => existing.type !== 'contradiction' || existing.category !== field
            || !existing.evidence.every((span) => evidence.some((support) => lineKey(support) === lineKey(span))));
          attach(item, finding);
        }
      }
    }
  }
}

function finish(items: State[], documents: SourceDocument[], base: ReturnType<typeof evaluateResearchV2>) {
  const candidates = [...base.candidates];
  const decisions = [...base.decisions];
  const found = new Map<string, Finding & { contextReason?: ContextReason }>();
  for (const item of items) {
    if (!item.action.length || item.action.some((span) => !resolveEvidence(documents, span))) throw new Error('Action without original source evidence.');
    for (const key of materialFields) {
      if (!live(item) || item.task[key] === null || item.material.some(({ field, value, evidence }) => field === key && equivalence(key, value) === equivalence(key, item.task[key])
        && evidence.length > 0 && evidence.every((span) => resolveEvidence(documents, span)))) continue;
      attach(item, note('insufficient_source_grounding', 'unsupported_field', 'unsupported_field', key, `The proposed ${key} has no exact source support. Confirm it before approving.`, item.action));
    }
    for (const entry of item.notes) {
      const key = JSON.stringify([entry.type, entry.code, entry.category, entry.evidence.map(lineKey).sort()]);
      const existing = found.get(key);
      if (existing) {
        if (!existing.taskIds.includes(item.task.id)) existing.taskIds.push(item.task.id);
      } else {
        const { reason: _reason, ...record } = entry;
        const reason = classifyNote(entry);
        found.set(key, { ...record, taskIds: [item.task.id], ...(reason ? { contextReason: reason } : {}) });
      }
    }
    const decision: Omit<DecisionRecord, 'candidateIndex' | 'kind' | 'extractionConfidence'> = {
      proposedAction: item.task.description, proposedFields: { date: item.task.date, phone: item.task.phone }, taskId: item.task.id,
      status: item.task.status, evidenceValidity: 'supported', supportingEvidence: item.task.evidence,
      conflictingEvidence: distinctEvidence(item.notes.flatMap(({ evidence }) => evidence)),
      supersessionEvidence: distinctEvidence(item.notes.filter(({ type }) => type === 'supersession').flatMap(({ evidence }) => evidence)),
      reasonCodes: item.notes.length ? [...new Set(item.notes.map(({ code }) => code))] : ['source_supported'], conditions: item.conditions,
      missingInformation: [...new Set(item.notes.filter(({ type }) => type === 'missing_detail').map(({ category }) => category))],
      reviewerChecks: item.notes.length ? [...new Set(item.notes.map(({ message }) => message))] : [item.satisfied.length ? 'The linked source confirms the prerequisite. Compare the evidence before approval.' : 'Compare the material details with the linked source before approval.'],
    };
    if (item.inherited) {
      candidates.push({ kind: item.task.kind, date: item.task.date, phone: item.task.phone, evidence: item.anchor } satisfies Candidate);
      decisions.push({ ...decision, candidateIndex: candidates.length - 1, kind: item.task.kind, extractionConfidence: null });
    } else {
      for (const index of item.indices) decisions[index] = { ...decisions[index]!, ...decision };
    }
  }
  const findings: Array<Finding & { contextReason?: ContextReason }> = [...found.values(), ...base.findings.filter(({ taskIds }) => !taskIds.length)];
  const contextDecisions = items.map(({ task, action, scope, scopeEvidence, material, notes, satisfied }) => ({ taskId: task.id, action, scope, scopeEvidence, material,
    status: task.status, reasons: [...notes.map((entry) => ({ code: classifyNote(entry), message: entry.message, evidence: entry.evidence })),
      ...(satisfied.length ? [{ code: 'confirmed_prerequisite' as const, message: 'The source records completion for the scoped prerequisite.', evidence: satisfied }] : [])], satisfied }));
  const rejected = decisions.filter(({ status }) => status === 'rejected').map((decision) => ({ candidateIndex: decision.candidateIndex,
    code: (decision.evidenceValidity === 'unsupported_action' ? 'unsupported_action' : 'insufficient_source_grounding') as ContextReason,
    evidence: candidates[decision.candidateIndex] ? [candidates[decision.candidateIndex]!.evidence].filter((span) => resolveEvidence(documents, span)) : [] }));
  return { documents, model: researchV3, candidates, tasks: items.map(({ task }) => task), decisions, findings, contextDecisions, rejected };
}

export function evaluateResearchV3(documents: SourceDocument[], { qwenRaw }: { qwenRaw?: string } = {}) {
  const base = evaluateResearchV2(documents, { qwenRaw });
  const context = collectContext(documents);
  const lookup = new Map(context.map((row) => [lineKey(row.evidence), row]));
  const fields = context.flatMap((row) => fieldStatement(row) ?? []);
  const states = base.tasks.map((task): State => {
    const linked = base.factProofs.filter(({ taskId }) => taskId === task.id);
    const action = distinctEvidence(linked.flatMap((item) => item.action));
    const indices = base.decisions.flatMap((row, index) => row.taskId === task.id ? [index] : []);
    const anchor = base.candidates[indices[0]!]!.evidence;
    const scoped = [anchor, ...action].flatMap((span) => lookup.get(lineKey(span)) ?? []);
    const notes = base.findings.filter(({ taskIds }) => taskIds.includes(task.id)).map(({ taskIds: _ids, ...finding }) => finding);
    const material = linked.flatMap((item) => item.fields.map(({ key, ...field }) => ({ field: key, ...field })));
    return { task: { ...task }, anchor, action, scope: [...new Set([...(task.visitId ? [task.visitId] : []), ...scoped.flatMap(({ refs }) => refs)])],
      scopeEvidence: distinctEvidence(scoped.flatMap((row) => row.scopeEvidence)), material,
      notes, conditions: [...new Set(indices.flatMap((index) => base.decisions[index]!.conditions))], indices, satisfied: [], inherited: false };
  });
  for (const state of states) {
    const document = documents.find(({ digest }) => digest === state.anchor.digest)!;
    if (live(state)) connectMaterial(state, context, fields, document);
  }
  applyCancellations(states, context.flatMap((row) => cancellationStatement(row) ?? []));
  const withRevisions = applyRevisions(states, context.flatMap((row) => revisionStatement(row) ?? []));
  flagUnlinkedContext(withRevisions, context, fields);
  attachPrerequisites(withRevisions, context);
  compareDestinationsAndTiming(withRevisions);
  return finish(withRevisions, documents, base);
}

export async function extractContextPacket(inputs: DocumentInput[]) {
  return evaluateResearchV3(await parsePacket(inputs));
}
