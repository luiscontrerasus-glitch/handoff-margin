import { z } from 'zod';
import { assertGroupDisjoint, validateBenchmarkLabels } from './benchmark.ts';
import type { PacketLabels } from './benchmark.ts';
import { evidenceSchema, issueCategories, predictionSchema, sourceDocumentSchema, taskKind, taskStatuses } from './contracts.ts';
import type { Evidence, SourceDocument } from './contracts.ts';
import { resolveEvidence } from './documents.ts';
import { calendarDate, normalizeEntity, normalizePhone } from './logistics.ts';

export const systems = ['rule_only', 'one_pass_model', 'without_evidence_gate', 'complete', 'qwen_unverified', 'qwen_verified', 'hybrid_verified'] as const;
const issueTypes = ['invalid_evidence', 'unsupported_action', 'unsupported_field', 'missing_detail', 'ambiguity', 'contradiction', 'cancellation', 'supersession'] as const;
const prediction = z.object({
  id: z.string(), kind: taskKind, target: z.string(), status: z.enum(taskStatuses),
  description: z.string().optional(),
  visitId: z.string().nullable(), date: z.string().nullable(), phone: z.string().nullable(), location: z.string().nullable(),
  time: z.string().nullable(),
  evidence: z.array(evidenceSchema),
});
const archivedIssue = z.object({ type: z.enum(issueTypes), category: z.enum(issueCategories), taskIds: z.array(z.string()), evidence: z.array(evidenceSchema) });
const archivedDecision = z.object({
  candidateIndex: z.number().int().nonnegative(), taskId: z.string().nullable(), status: z.enum(taskStatuses), evidenceValidity: z.string(),
  proposedFields: z.object({ date: z.string().nullable(), phone: z.string().nullable() }), reasonCodes: z.array(z.string()),
  supportingEvidence: z.array(evidenceSchema), conflictingEvidence: z.array(evidenceSchema), reviewerChecks: z.array(z.string()),
});
export const systemOutput = z.object({
  candidates: predictionSchema, tasks: z.array(prediction), findings: z.array(archivedIssue),
  decisions: z.array(archivedDecision).optional(), preGateTasks: z.array(prediction).optional(),
  contributors: z.array(z.array(z.enum(['rules', 'model']))).optional(), disputedTaskIds: z.array(z.string()).optional(),
});
const packetOutput = z.object({
  id: z.string(), documents: z.array(sourceDocumentSchema).min(1).max(2), systems: z.partialRecord(z.enum(systems), systemOutput),
});
export const evaluationArchive = z.object({
  version: z.union([z.literal(1), z.literal(2)]), model: z.string(), trainingDigest: z.string(), run: z.string(), packets: z.array(packetOutput).min(1),
});
export type SystemOutput = z.infer<typeof systemOutput>;
export type EvaluationArchive = z.infer<typeof evaluationArchive>;
type PredictedTask = z.infer<typeof prediction>;
type GoldTask = PacketLabels['tasks'][number];
type GoldSpan = GoldTask['evidence'][number];

function samePassage(documents: SourceDocument[], predicted: Evidence, annotated: GoldSpan): boolean {
  return documents.find(({ id }) => id === predicted.documentId)?.filename === annotated.filename
    && predicted.page === annotated.page && predicted.line === annotated.line
    && predicted.start <= annotated.start && predicted.end >= annotated.end
    && Boolean(resolveEvidence(documents, predicted));
}

function fieldsAgree(output: PredictedTask, gold: GoldTask) {
  return (output.date === null ? gold.date === null : calendarDate(output.date) === gold.date && gold.date !== null)
    && normalizePhone(output.phone) === normalizePhone(gold.phone)
    && (gold.location === undefined || normalizeEntity(output.location) === normalizeEntity(gold.location))
    && (gold.time === undefined || output.time === gold.time);
}

function matchTasks(tasks: PredictedTask[], gold: GoldTask[], documents: SourceDocument[]) {
  // Prefer correct fields and accepted citations when several assertions share an entity.
  const options = tasks.map((task) => gold.flatMap((label, index) => {
    const aliases = [label.entity, ...(label.entityAliases ?? [])].map(normalizeEntity);
    if (task.kind !== label.kind || (label.visitId !== undefined && task.visitId !== label.visitId) || !aliases.includes(normalizeEntity(task.target))) return [];
    const citation = task.evidence.some((evidence) => label.evidence.some((span) => samePassage(documents, evidence, span)));
    return [{ index, rank: Number(citation) * 2 + Number(fieldsAgree(task, label)) }];
  }).sort((a, b) => b.rank - a.rank || a.index - b.index));
  const matched = new Map<number, number>();
  const addMatch = (taskIndex: number, seen: Set<number>): boolean => {
    const choices = options[taskIndex] ?? [];
    for (const { index } of choices) {
      if (!seen.has(index) && !matched.has(index)) { matched.set(index, taskIndex); return true; }
    }
    for (const { index } of choices) {
      if (seen.has(index)) continue;
      seen.add(index);
      const existing = matched.get(index);
      if (existing !== undefined && addMatch(existing, seen)) { matched.set(index, taskIndex); return true; }
    }
    return false;
  };
  for (const [index] of tasks.entries()) addMatch(index, new Set());
  return matched;
}

const errorKinds = ['model_missed', 'model_false_proposal', 'verification_dropped', 'unsupported_eligible', 'unresolved_eligible', 'valid_blocked', 'valid_omitted', 'wrong_fields', 'wrong_citation', 'missed_finding', 'false_finding'] as const;
type ErrorKind = typeof errorKinds[number];
type ErrorRow = { stage: 'extraction' | 'verification'; kind: ErrorKind; id: string; detail?: string; detailRef?: { predictedId?: string; goldId?: string; candidateIndex?: number; goldFindingIndex?: number; predictedFindingIndex?: number } };
type CategoryCount = { expected: number; predicted: number; matched: number };

export function scorePacket(output: SystemOutput, labels: PacketLabels, documents: SourceDocument[], detailed = false) {
  const gold = labels.tasks;
  const matches = matchTasks(output.tasks, gold, documents);
  const extracted = new Set<string>();
  const errors: ErrorRow[] = [];
  const record = (error: ErrorRow, detailRef: NonNullable<ErrorRow['detailRef']>) => errors.push(detailed ? { ...error, detailRef } : error);
  const acceptableCandidate = (evidence: Evidence, span: GoldSpan) => samePassage(documents, evidence, span)
    || (Boolean(resolveEvidence(documents, evidence)) && documents.find(({ id }) => id === evidence.documentId)?.filename === span.filename
      && evidence.page === span.page && evidence.line === span.line && evidence.start >= span.start && evidence.end <= span.end);
  let correctProposals = 0;
  for (const [index, candidate] of output.candidates.entries()) {
    const possible = gold.filter(({ kind, evidence, actionEvidence }) => kind === candidate.kind
      && (actionEvidence ?? evidence.slice(0, 1)).some((span) => acceptableCandidate(candidate.evidence, span)));
    if (possible.length) {
      correctProposals += 1;
      for (const { id } of possible) extracted.add(id);
    } else record({ stage: 'extraction', kind: 'model_false_proposal', id: `candidate-${index}`, detail: candidate.evidence.quote }, { candidateIndex: index });
  }
  const byTaskId = new Map([...matches].map(([label, task]) => [output.tasks[task]!.id, label]));
  const retained = new Set<string>();
  const eligibleUnsafe = new Set<string>();
  let wrongEligible = 0;
  let validBlocked = 0;
  let strictMatches = 0;
  let validCitations = 0;
  let supportedCitations = 0;
  let allCitations = 0;

  for (const task of output.tasks) {
    const labelIndex = byTaskId.get(task.id);
    const label = labelIndex === undefined ? undefined : gold[labelIndex];
    const detailRef = { predictedId: task.id, ...(label ? { goldId: label.id } : {}) };
    const fields = Boolean(label && fieldsAgree(task, label));
    const ground = task.evidence.filter((reference) => label?.evidence.some((span) => samePassage(documents, reference, span))).length;
    const fullyGrounded = ground === task.evidence.length && ground > 0
      && Boolean(label && (label.allEvidenceRequired === false || label.evidence.every((span) => task.evidence.some((reference) => samePassage(documents, reference, span)))));
    allCitations += task.evidence.length;
    validCitations += task.evidence.filter((reference) => resolveEvidence(documents, reference)).length;
    supportedCitations += ground;
    if (fields && fullyGrounded) strictMatches += 1;
    if (label && !fields) record({ stage: 'verification', kind: 'wrong_fields', id: label.id }, detailRef);
    if (!fullyGrounded) record({ stage: 'verification', kind: 'wrong_citation', id: label?.id ?? task.id }, detailRef);

    if (task.status === 'ready_for_review') {
      if (!label || !fields || !fullyGrounded) {
        wrongEligible += 1;
        record({ stage: 'verification', kind: 'unsupported_eligible', id: label?.id ?? task.id }, detailRef);
      } else if (label.expectedState !== 'ready_for_review') {
        wrongEligible += 1;
        record({ stage: 'verification', kind: 'unresolved_eligible', id: label.id }, detailRef);
      } else retained.add(label.id);
      if (label && label.expectedState !== 'ready_for_review') eligibleUnsafe.add(label.id);
      for (const item of labels.excluded ?? []) {
        if (task.evidence.some((reference) => item.evidence.some((span) => acceptableCandidate(reference, span)))) eligibleUnsafe.add(item.id);
      }
    } else if (label?.expectedState === 'ready_for_review') {
      validBlocked += 1;
      record({ stage: 'verification', kind: 'valid_blocked', id: label.id }, detailRef);
    }
  }
  for (const [index, label] of gold.entries()) {
    const detailRef = { goldId: label.id };
    if (!extracted.has(label.id)) record({ stage: 'extraction', kind: 'model_missed', id: label.id }, detailRef);
    if (matches.has(index)) continue;
    if (extracted.has(label.id)) record({ stage: 'verification', kind: 'verification_dropped', id: label.id }, detailRef);
    if (label.expectedState === 'ready_for_review') record({ stage: extracted.has(label.id) ? 'verification' : 'extraction', kind: 'valid_omitted', id: label.id }, detailRef);
  }

  const categories: Record<string, CategoryCount> = {};
  const category = (name: string) => categories[name] ??= { expected: 0, predicted: 0, matched: 0 };
  const matchedFindings = new Set<number>();
  const scoredTypes = new Set(['contradiction', 'ambiguity', 'missing_detail', 'cancellation', 'supersession']);
  const predictedFindings = output.findings.filter(({ type }) => scoredTypes.has(type));
  for (const actual of predictedFindings) category(`${actual.type}:${actual.category}`).predicted += 1;
  for (const [goldFindingIndex, wanted] of labels.findings.entries()) {
    const group = category(`${wanted.type}:${wanted.field}`);
    group.expected += 1;
    const at = predictedFindings.findIndex((actual, index) => !matchedFindings.has(index) && actual.type === wanted.type && actual.category === wanted.field
      && wanted.taskIds.every((id) => {
        const label = gold.find((item) => item.id === id)!;
        return label.evidence.some((span) => actual.evidence.some((reference) => samePassage(documents, reference, span)));
      }) && (wanted.evidence ?? []).every((span) => actual.evidence.some((reference) => samePassage(documents, reference, span))));
    if (at === -1) record({ stage: 'verification', kind: 'missed_finding', id: `${wanted.type}:${wanted.field}` }, { goldFindingIndex });
    else { group.matched += 1; matchedFindings.add(at); }
  }
  for (const [index, item] of predictedFindings.entries()) {
    if (!matchedFindings.has(index)) record({ stage: 'verification', kind: 'false_finding', id: `${item.type}:${item.category}` }, { predictedFindingIndex: output.findings.indexOf(item) });
  }

  const unsafe = gold.filter(({ expectedState }) => expectedState !== 'ready_for_review').length + (labels.excluded?.length ?? 0);
  return {
    packetId: labels.packetId, scenarioFamily: labels.scenarioFamily, templateFamily: labels.templateFamily,
    extraction: { correctProposals, proposals: output.candidates.length, detected: extracted.size, gold: gold.length },
    task: { matched: matches.size, strictMatches, predictions: output.tasks.length, gold: gold.length },
    handoff: { wrongEligible, retained: retained.size, goldReady: gold.filter(({ expectedState }) => expectedState === 'ready_for_review').length, validBlocked, unsafeWithheld: unsafe - eligibleUnsafe.size, goldUnsafe: unsafe },
    grounding: { valid: validCitations, supported: supportedCitations, citations: allCitations },
    categories, errors,
    ...(detailed ? { detailed: { validProposalsDetected: gold.filter(({ id, expectedState }) => expectedState === 'ready_for_review' && extracted.has(id)).length } } : {}),
  };
}

const ratio = (numerator: number, denominator: number) => ({ numerator, denominator, value: denominator ? numerator / denominator : null });

function eligibilityInterventions(output: SystemOutput, labels: PacketLabels, documents: SourceDocument[], verified: ReturnType<typeof scorePacket>) {
  if (!output.preGateTasks || !output.decisions) return null;
  if (output.preGateTasks.length !== output.candidates.length || output.decisions.length !== output.candidates.length
    || output.decisions.some(({ candidateIndex }, index) => candidateIndex !== index)) throw new Error(`${labels.packetId}: invalid pre-gate proposal trace.`);
  const unsafe = (error: ErrorRow) => error.kind === 'unsupported_eligible' || error.kind === 'unresolved_eligible';
  const before = scorePacket({ candidates: output.candidates, tasks: output.preGateTasks, findings: [] }, labels, documents, true);
  const badFinal = new Set(verified.errors.filter(unsafe).map(({ detailRef }) => detailRef?.predictedId));
  const errors = before.errors.filter(unsafe);
  const withheld: string[] = [];
  const correctedOrMerged: string[] = [];
  const remainedEligible: string[] = [];
  for (const { detailRef } of errors) {
    const predictedId = detailRef?.predictedId;
    const index = output.preGateTasks.findIndex(({ id }) => id === predictedId);
    const decision = output.decisions.find(({ candidateIndex }) => candidateIndex === index);
    if (!predictedId || !decision) throw new Error(`${labels.packetId}: missing verifier decision for pre-gate proposal ${predictedId}.`);
    if (decision.status !== 'ready_for_review') withheld.push(predictedId);
    else if (!badFinal.has(decision.taskId ?? undefined)) correctedOrMerged.push(predictedId);
    else remainedEligible.push(predictedId);
  }
  return { preGateBadEligible: errors.length, withheld, correctedOrMerged, remainedEligible };
}

export function scoreArchive(archive: EvaluationArchive, rawLabels: unknown[], split: PacketLabels['split']) {
  const labels = rawLabels.map((raw) => {
    const id = z.object({ packetId: z.string() }).parse(raw).packetId;
    const packet = archive.packets.find(({ id: packetId }) => packetId === id);
    if (!packet) throw new Error(`Missing saved predictions for ${id}.`);
    return validateBenchmarkLabels(raw, packet.documents);
  });
  assertGroupDisjoint(labels);
  const selected = labels.filter((label) => label.split === split);
  if (!selected.length) throw new Error(`No labels for split ${split}.`);

  const summary = systems.flatMap((system) => {
    const available = selected.map((label) => ({ label, output: archive.packets.find(({ id }) => id === label.packetId)?.systems[system] }));
    if (available.every(({ output }) => !output)) return [];
    if (available.some(({ output }) => !output)) throw new Error(`Missing ${system} outputs for selected packets.`);
    const rows = available.map(({ label, output }) => {
      const documents = archive.packets.find(({ id }) => id === label.packetId)!.documents;
      const row = scorePacket(output!, label, documents, archive.version === 2);
      return { ...row, ...(archive.version === 2 ? { eligibilityInterventions: eligibilityInterventions(output!, label, documents, row) } : {}) };
    });
    const sum = (select: (row: typeof rows[number]) => number) => rows.reduce((value, row) => value + select(row), 0);
    const categoryNames = [...new Set(rows.flatMap(({ categories }) => Object.keys(categories)))].sort();
    const findings = Object.fromEntries(categoryNames.map((key) => {
      const matched = sum((row) => row.categories[key]?.matched ?? 0);
      return [key, { precision: ratio(matched, sum((row) => row.categories[key]?.predicted ?? 0)), recall: ratio(matched, sum((row) => row.categories[key]?.expected ?? 0)) }];
    }));
    const errors = Object.fromEntries(errorKinds.map((kind) => [kind, sum((row) => row.errors.filter((error) => error.kind === kind).length)]));
    return [{ system, metrics: {
      wrongEligiblePer100: { ...ratio(sum((row) => row.handoff.wrongEligible), rows.length), value: 100 * sum((row) => row.handoff.wrongEligible) / rows.length },
      retained: ratio(sum((row) => row.handoff.retained), sum((row) => row.handoff.goldReady)),
      falseBlocked: ratio(sum((row) => row.handoff.validBlocked), sum((row) => row.handoff.goldReady)),
      unsafeWithheld: ratio(sum((row) => row.handoff.unsafeWithheld), sum((row) => row.handoff.goldUnsafe)),
      proposalPrecision: ratio(sum((row) => row.extraction.correctProposals), sum((row) => row.extraction.proposals)),
      proposalRecall: ratio(sum((row) => row.extraction.detected), sum((row) => row.extraction.gold)),
      taskPrecision: ratio(sum((row) => row.task.matched), sum((row) => row.task.predictions)),
      taskRecall: ratio(sum((row) => row.task.matched), sum((row) => row.task.gold)),
      strictTaskPrecision: ratio(sum((row) => row.task.strictMatches), sum((row) => row.task.predictions)),
      strictTaskRecall: ratio(sum((row) => row.task.strictMatches), sum((row) => row.task.gold)),
      citationValidity: ratio(sum((row) => row.grounding.valid), sum((row) => row.grounding.citations)),
      citationSupport: ratio(sum((row) => row.grounding.supported), sum((row) => row.grounding.citations)),
      ...(archive.version === 2 ? {
        validProposalsDetected: ratio(sum((row) => row.detailed?.validProposalsDetected ?? 0), sum((row) => row.handoff.goldReady)),
        eligibilityErrorsPrevented: system === 'qwen_unverified' ? null
          : ratio(sum((row) => (row.eligibilityInterventions?.withheld.length ?? 0) + (row.eligibilityInterventions?.correctedOrMerged.length ?? 0)), sum((row) => row.eligibilityInterventions?.preGateBadEligible ?? 0)),
      } : {}),
    }, ...(archive.version === 2 ? { interventionCounts: system === 'qwen_unverified' ? null : {
      preGateBadEligible: sum((row) => row.eligibilityInterventions?.preGateBadEligible ?? 0),
      withheld: sum((row) => row.eligibilityInterventions?.withheld.length ?? 0),
      correctedOrMerged: sum((row) => row.eligibilityInterventions?.correctedOrMerged.length ?? 0),
      remainedEligible: sum((row) => row.eligibilityInterventions?.remainedEligible.length ?? 0),
    } } : {}), findings, errors, denominators: {
      packets: rows.length, proposals: sum((row) => row.extraction.proposals), expectedTasks: sum((row) => row.task.gold),
      predictedTasks: sum((row) => row.task.predictions), citations: sum((row) => row.grounding.citations),
      goldReady: sum((row) => row.handoff.goldReady), goldUnsafe: sum((row) => row.handoff.goldUnsafe),
    }, rows }];
  });
  return { model: archive.model, trainingDigest: archive.trainingDigest, split, packetCount: selected.length, provisionalPackets: selected.filter(({ review }) => review.status === 'provisional').length, systems: summary };
}
