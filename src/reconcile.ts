import type { Evidence, IssueCategory, TaskStatus } from './contracts.ts';
import { calendarDate, normalizeEntity, normalizePhone } from './logistics.ts';
import { uniqueEvidence } from './packet-context.ts';
import type { PacketIndex, SourceInstruction, SourceIssue } from './packet-context.ts';

type Notice = PacketIndex['notices'][number];
type Correction = Extract<Notice, { type: 'correction' }>;
type Resolution = { status: TaskStatus; issues: SourceIssue[]; correctionEvidence: Evidence[] };

export function anchorKey(evidence: Pick<Evidence, 'documentId' | 'page' | 'line'>): string {
  return `${evidence.documentId}:${evidence.page}:${evidence.line}`;
}

const comparableDate = (instruction: SourceInstruction) => calendarDate(instruction.date);

export function taskKey(instruction: SourceInstruction): string {
  const { kind, visitId, target, phone, location, date, dateRelation, purpose, conditions, issues, time } = instruction;
  const canonicalDateRelation = dateRelation ?? (kind === 'attend' ? 'on' : null);
  return JSON.stringify([
    kind, visitId, normalizeEntity(target), calendarDate(date) ?? date, canonicalDateRelation,
    normalizePhone(phone), normalizeEntity(location), time, purpose, conditions.map(normalizeEntity),
    issues.map(({ code, category }) => `${code}:${category}`).sort(),
  ]);
}

function correctionChain(corrections: Correction[], start: string): Correction[] | null {
  const visited = new Set<string>();
  const trail: Correction[] = [];
  let current = start;
  while (!visited.has(current)) {
    visited.add(current);
    const outgoing = corrections.filter(({ from }) => from === current);
    if (!outgoing.length) return trail;
    if (new Set(outgoing.map(({ to }) => to)).size > 1) return null;
    trail.push(...outgoing);
    current = outgoing[0]!.to;
  }
  return null;
}

function resolveAuthority(instruction: SourceInstruction, notices: Notice[]): Resolution {
  const resolution: Resolution = {
    status: instruction.issues.length ? 'needs_clarification' : 'ready_for_review',
    issues: [...instruction.issues], correctionEvidence: [],
  };
  const relevant = notices.filter((notice) => 'visitId' in notice && notice.visitId === instruction.visitId);
  const appointment = instruction.kind === 'attend' || instruction.kind === 'schedule';
  const prohibited = notices.filter((notice): notice is Extract<Notice, { type: 'prohibition' }> => notice.type === 'prohibition'
    && notice.instruction.kind === instruction.kind
    && normalizeEntity(notice.instruction.target) === normalizeEntity(instruction.target)
    && (!notice.instruction.date || calendarDate(notice.instruction.date) === comparableDate(instruction))
    && (!notice.instruction.location || normalizeEntity(notice.instruction.location) === normalizeEntity(instruction.location)));
  const directlyLinkedVisit = Boolean(instruction.visitId);
  if (!appointment && !directlyLinkedVisit && !prohibited.length) return resolution;

  const corrections = appointment ? relevant.filter((notice): notice is Correction => notice.type === 'correction') : [];
  const cancellations = [...relevant.filter(({ type }) => type === 'cancellation'), ...prohibited];
  const unclear = relevant.filter(({ type }) => type === 'unclear_update');
  const conflictingCorrections = corrections.some(({ from }) => correctionChain(corrections, from) === null);
  const conditionalProhibition = prohibited.some(({ instruction }) => instruction.conditions.length || instruction.uncertain);
  const uncertainVisitProhibition = appointment && prohibited.some(({ instruction }) => !instruction.date);
  if (unclear.length || conflictingCorrections || conditionalProhibition || uncertainVisitProhibition || (cancellations.length && corrections.length)) {
    resolution.status = 'needs_clarification';
    resolution.correctionEvidence = uniqueEvidence(corrections.map(({ evidence }) => evidence));
    resolution.issues.push({
      type: 'ambiguity', code: 'uncertain_precedence', category: 'authority',
      message: 'Confirm which instruction is current with the care team.',
      evidence: uniqueEvidence([...instruction.evidence, ...[...corrections, ...cancellations, ...unclear].map(({ evidence }) => evidence)]),
    });
    return resolution;
  }
  if (cancellations.length) {
    resolution.status = 'cancelled';
    resolution.issues.push({ type: 'cancellation', code: 'explicit_cancellation', category: 'cancellation', message: 'A packet source explicitly cancels or prohibits this instruction.', evidence: uniqueEvidence([...instruction.evidence, ...cancellations.map(({ evidence }) => evidence)]) });
    return resolution;
  }

  const currentDate = comparableDate(instruction);
  if (currentDate) {
    const chain = correctionChain(corrections, currentDate) ?? [];
    if (chain.length && instruction.kind === 'attend') {
      resolution.status = 'superseded';
      resolution.correctionEvidence = uniqueEvidence(chain.map(({ evidence }) => evidence));
      resolution.issues.push({ type: 'supersession', code: 'explicit_supersession', category: 'supersession', message: 'An explicit correction replaces this date for the same visit.', evidence: uniqueEvidence([...instruction.evidence, ...resolution.correctionEvidence]) });
    } else if (instruction.kind === 'attend') {
      resolution.correctionEvidence = uniqueEvidence(corrections.filter(({ to }) => to === currentDate).map(({ evidence }) => evidence));
    }
  }
  return resolution;
}

type PairIssue = { anchors: string[]; issue: SourceIssue };

function comparePair(first: SourceInstruction, second: SourceInstruction): SourceIssue[] {
  if (first.kind !== second.kind || (first.visitId && second.visitId && first.visitId !== second.visitId)) return [];
  const sameTarget = normalizeEntity(first.target) === normalizeEntity(second.target);
  const appointment = first.kind === 'attend' || first.kind === 'schedule';
  const sameVisit = Boolean(appointment && first.visitId && first.visitId === second.visitId);
  const sameDesk = first.kind === 'call_equipment' && sameTarget;
  if (!sameTarget && !sameVisit) return [];

  const differences: Array<[IssueCategory, string | null, string | null]> = [
    ['date', comparableDate(first), comparableDate(second)],
    ['time', first.time, second.time],
    ['location', normalizeEntity(first.location), normalizeEntity(second.location)],
    ['phone', normalizePhone(first.phone), normalizePhone(second.phone)],
    ['purpose', first.purpose, second.purpose],
  ];
  const evidence = uniqueEvidence([...first.evidence, ...second.evidence]);
  const issues: SourceIssue[] = differences.flatMap(([category, a, b]) => a && b && a !== b ? [{
    type: sameVisit || sameDesk ? 'contradiction' : 'ambiguity',
    code: sameVisit || sameDesk ? 'incompatible_instructions' : 'uncertain_identity',
    category, evidence,
    message: `The packet lists different ${category} values. Confirm which applies with the care team.`,
  }] : []);
  const firstConditions = first.conditions.map(normalizeEntity).join('|');
  const secondConditions = second.conditions.map(normalizeEntity).join('|');
  if (firstConditions !== secondConditions && (sameVisit || (sameTarget && !issues.length))) {
    issues.push({ type: 'ambiguity', category: 'condition', code: 'unresolved_condition', message: 'The sources differ on whether a prerequisite applies. Confirm before assigning.', evidence });
  }
  return issues;
}

export function reconcilePacket({ instructions, notices }: PacketIndex) {
  const resolutions = new Map(instructions.map((row) => [anchorKey(row.anchor), resolveAuthority(row, notices)]));
  const comparison: PairIssue[] = [];
  const active = instructions.filter((row) => {
    const status = resolutions.get(anchorKey(row.anchor))?.status;
    return status !== 'superseded' && status !== 'cancelled';
  });
  for (const [index, first] of active.entries()) {
    const left = anchorKey(first.anchor);
    for (const second of active.slice(index + 1)) {
      const right = anchorKey(second.anchor);
      for (const issue of comparePair(first, second)) {
        resolutions.get(left)!.status = 'needs_clarification';
        resolutions.get(right)!.status = 'needs_clarification';
        comparison.push({ anchors: [left, right], issue });
      }
    }
  }
  return { resolutions, comparison };
}
