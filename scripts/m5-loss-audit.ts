import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { packetLabels } from '../src/benchmark.ts';
import type { PacketLabels } from '../src/benchmark.ts';
import type { Evidence, SourceDocument } from '../src/contracts.ts';
import { resolveEvidence } from '../src/documents.ts';
import { evaluationArchive } from '../src/evaluation.ts';
import type { SystemOutput } from '../src/evaluation.ts';
import { calendarDate, normalizeEntity, normalizePhone } from '../src/logistics.ts';
import { indexPacket } from '../src/packet-context.ts';
import { artifactJson, ledgerJsonl } from './development-artifacts.ts';

type Gold = PacketLabels['tasks'][number];
type Task = SystemOutput['tasks'][number];
type Span = Gold['evidence'][number];

// Maximum-weight one-to-one assignment. Zero-weight dummy matches are discarded.
export function bestMatching(weights: number[][], columns: number) {
  const size = Math.max(weights.length, columns);
  const left = Array<number>(size + 1).fill(0), right = left.slice(), previous = left.slice(), owner = left.slice();
  for (let row = 1; row <= size; row += 1) {
    owner[0] = row;
    const distance = Array<number>(size + 1).fill(Infinity), used = Array<boolean>(size + 1).fill(false);
    let column = 0;
    do {
      used[column] = true;
      const from = owner[column]!;
      let next = 0;
      let delta = Infinity;
      for (let to = 1; to <= size; to += 1) {
        if (used[to]) continue;
        const cost = -(weights[from - 1]?.[to - 1] ?? 0) - left[from]! - right[to]!;
        if (cost < distance[to]!) { distance[to] = cost; previous[to] = column; }
        if (distance[to]! < delta) { delta = distance[to]!; next = to; }
      }
      for (let to = 0; to <= size; to += 1) {
        if (used[to]) { left[owner[to]!] = left[owner[to]!]! + delta; right[to] = right[to]! - delta; }
        else distance[to] = distance[to]! - delta;
      }
      column = next;
    } while (owner[column] !== 0);
    while (column) { const from = previous[column]!; owner[column] = owner[from]!; column = from; }
  }
  return new Map(owner.slice(1, columns + 1).flatMap((row, col) => weights[row - 1]?.[col] ? [[col, row - 1] as const] : []));
}

const aliases = (gold: Gold) => [gold.entity, ...(gold.entityAliases ?? [])].map(normalizeEntity);
export const sameIdentity = (task: Task, gold: Gold) => task.kind === gold.kind && aliases(gold).includes(normalizeEntity(task.target))
  && (gold.visitId === undefined || task.visitId === gold.visitId);
function fields(task: Task, gold: Gold) {
  return {
    date: [calendarDate(task.date), gold.date], phone: [normalizePhone(task.phone), normalizePhone(gold.phone)],
    location: [normalizeEntity(task.location), gold.location === undefined ? normalizeEntity(task.location) : normalizeEntity(gold.location)],
    time: [task.time, gold.time === undefined ? task.time : gold.time],
  } as const;
}
export function sameLine(documents: SourceDocument[], citation: Evidence, span: Span) {
  return documents.find(({ id }) => id === citation.documentId)?.filename === span.filename && citation.page === span.page && citation.line === span.line;
}
function supports(documents: SourceDocument[], citation: Evidence, span: Span) {
  return sameLine(documents, citation, span) && citation.start <= span.start && citation.end >= span.end && Boolean(resolveEvidence(documents, citation));
}
const differences = (task: Task, gold: Gold) => Object.entries(fields(task, gold)).filter(([, [actual, wanted]]) => actual !== wanted);
const grounded = (task: Task, gold: Gold, documents: SourceDocument[]) => task.evidence.length > 0
  && task.evidence.every((item) => gold.evidence.some((span) => supports(documents, item, span)))
  && (gold.allEvidenceRequired === false || gold.evidence.every((span) => task.evidence.some((item) => supports(documents, item, span))));

export function auditOutput(output: SystemOutput, labels: PacketLabels, documents: SourceDocument[], legacyIndex: ReturnType<typeof indexPacket>) {
  const size = Math.max(output.tasks.length, labels.tasks.length) + 1;
  const weights = output.tasks.map((task) => labels.tasks.map((gold) => !sameIdentity(task, gold) ? 0
    : size ** 2 + Number(grounded(task, gold, documents) && differences(task, gold).length === 0) * size
      + Number(task.evidence.some((e) => gold.evidence.some((s) => supports(documents, e, s))))));
  const matches = bestMatching(weights, labels.tasks.length);
  const proposalWeights = output.candidates.map((candidate) => labels.tasks.map((gold) => {
    if (candidate.kind !== gold.kind || !resolveEvidence(documents, candidate.evidence)) return 0;
    return Number((gold.actionEvidence ?? gold.evidence.slice(0, 1)).some((span) => sameLine(documents, candidate.evidence, span)
      && ((candidate.evidence.start <= span.start && candidate.evidence.end >= span.end) || (candidate.evidence.start >= span.start && candidate.evidence.end <= span.end))));
  }));
  const proposals = bestMatching(proposalWeights, labels.tasks.length);
  const tasks = labels.tasks.map((gold, index) => {
    const matched = matches.get(index);
    const task = matched === undefined ? undefined : output.tasks[matched];
    const anchors = gold.actionEvidence ?? gold.evidence.slice(0, 1);
    const candidateRecords = output.candidates.flatMap((candidate, candidateIndex) => anchors.some((span) => sameLine(documents, candidate.evidence, span))
      ? [{ candidateIndex, candidate, decision: output.decisions?.find((decision) => decision.candidateIndex === candidateIndex) ?? null }] : []);
    const compact = candidateRecords.filter(({ candidate }) => candidate.kind === gold.kind);
    const sourceIndex = legacyIndex.instructions.filter(({ anchor }) => anchors.some((span) => sameLine(documents, anchor, span)));
    const mismatches = task ? differences(task, gold) : [];
    const missingEvidence = task ? gold.evidence.filter((span) => !task.evidence.some((reference) => supports(documents, reference, span))) : gold.evidence;
    const linked = task ? grounded(task, gold, documents) : false;
    const otherAtAnchor = output.tasks.filter(({ evidence }) => evidence.some((reference) => anchors.some((span) => sameLine(documents, reference, span))));
    const wrongStatus = Boolean(task && task.status !== gold.expectedState);
    const reasons = candidateRecords.flatMap(({ decision }) => decision?.reasonCodes ?? []);
    const finding = labels.findings.find(({ taskIds }) => taskIds.includes(gold.id));
    let stage = 'retained_or_correctly_withheld';
    if (task) {
      if (wrongStatus && (finding?.type === 'cancellation' || finding?.type === 'supersession' || reasons.includes('incompatible_instructions') || reasons.includes('uncertain_precedence'))) stage = 'cancellation_or_supersession_scope';
      else if (wrongStatus && finding?.field === 'condition') stage = 'conditional_language';
      else if (mismatches.some(([key]) => ['date', 'time', 'phone'].includes(key))) stage = 'date_time_or_contact_association';
      else if (mismatches.length || !linked) stage = 'broken_field_or_source_link';
      else if (wrongStatus) stage = 'eligibility_classification';
    } else if (otherAtAnchor.some((candidate) => candidate.kind === gold.kind)) {
      stage = otherAtAnchor.some((candidate) => sameIdentity(candidate, gold)) ? 'task_identity_merge_or_collision' : 'task_identity_or_entity_normalization';
    } else if (compact.some(({ decision }) => decision?.evidenceValidity === 'invalid_citation')) stage = 'broken_field_or_source_link';
    else if (compact.some(({ decision }) => decision?.status === 'rejected')) stage = 'verification_rejected_matching_proposal';
    else if (candidateRecords.length && !compact.length) stage = 'incorrect_task_classification';
    else if (compact.length) stage = 'proposal_not_recovered_as_task';
    else if ((output.preGateTasks ?? output.tasks).some(({ description, kind }) => kind === gold.kind && description
      && anchors.some(({ quote }) => normalizeEntity(quote) === normalizeEntity(description)))) stage = 'broken_field_or_source_link';
    else if (finding?.type === 'supersession') stage = 'cancellation_or_supersession_scope';
    else stage = 'extraction_omission';
    return { gold, stage, candidateRecords, sourceIndex, task: task ?? null, otherAtAnchor, mismatches, missingEvidence, linked,
      retained: Boolean(task?.status === 'ready_for_review' && gold.expectedState === 'ready_for_review' && linked && !mismatches.length),
      diagnostic: { correctProposal: proposalWeights.some((row) => row[index] === 1), oneToOneProposal: proposals.has(index), wrongStatus } };
  });
  return { tasks, matching: { matched: matches.size, oneToOneProposed: proposals.size, readyProposed: tasks.filter((row) => row.diagnostic.oneToOneProposal && row.gold.expectedState === 'ready_for_review').length,
    retained: tasks.filter((row) => row.retained).length, strict: tasks.filter(({ task, linked, mismatches }) => task && linked && !mismatches.length).length,
    wrongEligible: output.tasks.filter((task) => task.status === 'ready_for_review').length - tasks.filter((row) => row.retained).length } };
}

export function summarizeAudit(rows: ReturnType<typeof auditOutput>['tasks']) {
  const breakdown: Record<string, number> = {};
  for (const { stage } of rows) breakdown[stage] = (breakdown[stage] ?? 0) + 1;
  return breakdown;
}

async function run() {
  const root = new URL('../benchmark/results/m5-held-out/', import.meta.url);
  const read = async (path: string) => JSON.parse(await readFile(new URL(path, root), 'utf8'));
  const archive = evaluationArchive.parse(await read('predictions.json'));
  const labels = z.array(packetLabels).parse(await read('labels.json'));
  const rows = archive.packets.flatMap(({ id, documents, systems }) => {
    const gold = labels.find(({ packetId }) => packetId === id)!;
    const index = indexPacket(documents);
    return Object.entries(systems).map(([system, output]) => ({ id, system, ...auditOutput(output, gold, documents, index) }));
  });
  const findings = [...new Set(rows.map(({ system }) => system))].map((system) => {
    const group = rows.filter((row) => row.system === system);
    const tasks = group.flatMap((row) => row.tasks);
    const ready = tasks.filter(({ gold }) => gold.expectedState === 'ready_for_review');
    const matching = Object.fromEntries(Object.keys(group[0]!.matching).map((key) => [key, group.reduce((sum, row) => sum + row.matching[key as keyof typeof row.matching], 0)]));
    return { system, gold: tasks.length, goldReady: ready.length, readyBreakdown: summarizeAudit(ready), allBreakdown: summarizeAudit(tasks), alternateMatchingDiagnostic: matching };
  });
  const output = new URL('../benchmark/results/m55-audit/', import.meta.url);
  await mkdir(output, { recursive: true });
  await writeFile(new URL('summary.json', output), artifactJson({ stage: 'post-hoc failure investigation', originalRun: archive.run, systems: findings }));
  await writeFile(new URL('gold-stage-ledger.jsonl', output), ledgerJsonl(rows.flatMap(({ id, system, tasks }) => tasks.map((row) => ({ id, system, ...row })))));
  console.log(JSON.stringify(findings, null, 2));
}

if (import.meta.main) await run();
