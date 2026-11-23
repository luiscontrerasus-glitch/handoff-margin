import { z } from 'zod';
import { issueCategories, taskKind, taskStatuses } from './contracts.ts';
import type { SourceDocument } from './contracts.ts';

export const labeledSpan = z.strictObject({
  filename: z.string().min(1),
  page: z.number().int().positive(),
  line: z.number().int().positive(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  quote: z.string().min(1),
});

export const packetLabels = z.strictObject({
  version: z.literal(1),
  packetId: z.string().min(1),
  split: z.enum(['smoke', 'development', 'held_out']),
  scenarioFamily: z.string().min(1),
  templateFamily: z.string().min(1),
  sourceTemplateFamilies: z.array(z.string().min(1)).min(1).optional(),
  review: z.strictObject({
    status: z.enum(['provisional', 'independently_checked']),
    origin: z.literal('developer_reviewed_synthetic').optional(),
    annotators: z.array(z.string().min(1)),
    decisions: z.array(z.strictObject({ item: z.string().min(1), adjudicator: z.string().min(1), rationale: z.string().min(1) })),
  }),
  tasks: z.array(z.strictObject({
    id: z.string().min(1),
    kind: taskKind,
    entity: z.string().min(1),
    entityAliases: z.array(z.string().min(1)).optional(),
    visitId: z.string().min(1).nullable().optional(),
    expectedState: z.enum(taskStatuses.filter((status) => status !== 'rejected')),
    date: z.iso.date().nullable(),
    phone: z.string().nullable(),
    location: z.string().nullable().optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    evidence: z.array(labeledSpan).min(1),
    actionEvidence: z.array(labeledSpan).min(1).optional(),
    allEvidenceRequired: z.literal(false).optional(),
  })),
  findings: z.array(z.strictObject({
    type: z.enum(['contradiction', 'ambiguity', 'missing_detail', 'cancellation', 'supersession']),
    field: z.enum(issueCategories),
    taskIds: z.array(z.string().min(1)).min(1),
    searchedScope: z.string().min(1).nullable(),
    evidence: z.array(labeledSpan).optional(),
  })),
  excluded: z.array(z.strictObject({ id: z.string().min(1), reason: z.string().min(1), evidence: z.array(labeledSpan).min(1) })).optional(),
});

export type PacketLabels = z.infer<typeof packetLabels>;

export function validateBenchmarkLabels(input: unknown, documents: SourceDocument[]): PacketLabels {
  const labels = packetLabels.parse(input);
  const { tasks, findings, review, packetId } = labels;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const ids = [...tasks, ...(labels.excluded ?? [])].map(({ id }) => id);
  if (new Set(ids).size !== ids.length) throw new Error(`${packetId}: duplicate task label IDs.`);
  if (review.status === 'independently_checked' && new Set(review.annotators).size < 2) {
    throw new Error(`${packetId}: independently checked labels require two named reviewer aliases.`);
  }
  for (const decision of review.decisions) {
    if (review.annotators.includes(decision.adjudicator)) throw new Error(`${packetId}: use a separate adjudicator.`);
  }
  const evidenceRecords = [...tasks, ...(labels.excluded ?? []), ...findings.map((finding) => ({ id: `${finding.type}:${finding.field}`, evidence: finding.evidence ?? [] }))];
  for (const record of evidenceRecords) {
    for (const span of record.evidence) {
      const matches = documents.filter(({ filename }) => filename === span.filename);
      const line = matches.length === 1 ? matches[0]?.lines.find(({ page, line }) => page === span.page && line === span.line) : undefined;
      if (!line || span.start >= span.end || span.end > line.text.length || line.text.slice(span.start, span.end) !== span.quote) {
        throw new Error(`${packetId}: invalid gold evidence for ${record.id}.`);
      }
    }
  }
  for (const task of tasks) {
    if (task.actionEvidence?.some((anchor) => !task.evidence.some((span) =>
      span.filename === anchor.filename && span.page === anchor.page && span.line === anchor.line
      && span.start <= anchor.start && span.end >= anchor.end
      && span.quote.slice(anchor.start - span.start, anchor.end - span.start) === anchor.quote
      && anchor.start < anchor.end))) throw new Error(`${packetId}: task action anchors must be part of its audited source evidence.`);
  }
  for (const finding of findings) {
    const uniqueIds = new Set(finding.taskIds);
    if (uniqueIds.size !== finding.taskIds.length || finding.taskIds.some((id) => !byId.has(id) || byId.get(id)?.expectedState === 'ready_for_review')) {
      throw new Error(`${packetId}: finding must refer to distinct blocked assertions.`);
    }
    if (finding.type === 'contradiction' && uniqueIds.size < 2 && (finding.evidence?.length ?? 0) < 2) {
      throw new Error(`${packetId}: contradiction needs two assertions or two conflicting evidence spans.`);
    }
    if (finding.type === 'missing_detail' && !finding.searchedScope) throw new Error(`${packetId}: missing detail needs a searched scope.`);
  }
  if (tasks.some((task) => task.expectedState !== 'ready_for_review' && !findings.some(({ taskIds }) => taskIds.includes(task.id)))) {
    throw new Error(`${packetId}: blocked assertion has no linked finding.`);
  }
  return labels;
}

export function assertGroupDisjoint(packets: PacketLabels[]) {
  const splitByGroup = new Map<string, PacketLabels['split']>();
  const packetIds = new Set<string>();
  for (const { packetId, split, scenarioFamily, templateFamily, sourceTemplateFamilies } of packets) {
    if (packetIds.has(packetId)) throw new Error(`${packetId}: duplicate packet ID.`);
    packetIds.add(packetId);
    for (const group of [`scenario:${scenarioFamily}`, `template:${templateFamily}`, ...(sourceTemplateFamilies ?? []).map((family) => `template:${family}`)]) {
      const existing = splitByGroup.get(group);
      if (existing && existing !== split) throw new Error(`${group} crosses benchmark splits.`);
      splitByGroup.set(group, split);
    }
  }
}
