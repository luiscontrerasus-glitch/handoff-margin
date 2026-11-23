import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { packetLabels, validateBenchmarkLabels } from '../src/benchmark.ts';
import type { PacketLabels } from '../src/benchmark.ts';
import { predictionSchema, sourceDocumentSchema } from '../src/contracts.ts';
import type { SourceDocument } from '../src/contracts.ts';
import { parsePacket } from '../src/documents.ts';
import { buildErrorLedger } from '../src/error-ledger.ts';
import { evaluationArchive, scoreArchive, systemOutput } from '../src/evaluation.ts';
import type { SystemOutput } from '../src/evaluation.ts';
import { extractRuleCandidates } from '../src/hybrid.ts';
import { createLocalModel } from '../src/model.ts';
import { indexPacket } from '../src/packet-context.ts';
import { verifyCandidates } from '../src/pipeline.ts';
import { projectQwenResponse, qwenResponseSchema } from '../src/qwen-projection.ts';
import { evaluateResearchV2 } from '../src/research-v2/pipeline.ts';
import { ledgerJsonl } from './development-artifacts.ts';
import { fileDigests, hashJson, json, repo, sha, writeJson } from './held-out-inputs.ts';
import { captureQwen, checkQwen, frozenQwen, heldOutTrace } from './held-out-qwen.ts';
import { auditOutput } from './m5-loss-audit.ts';
import { implementationDigests } from './research-v2-cohort.ts';

const keys = ['frozen_rules', 'frozen_classifier', 'frozen_qwen_alone', 'frozen_qwen_verified', 'v2_rules', 'v2_hybrid', 'v2_without_completeness'] as const;
const evaluated = z.object({ version: z.literal(1), label: z.string(), split: z.enum(['held_out', 'development']),
  packets: z.array(z.object({ id: z.string(), documents: z.array(sourceDocumentSchema), systems: z.record(z.enum(keys), systemOutput) })),
});
type Study = z.infer<typeof evaluated>;
type Base = { rule_only: SystemOutput; complete: SystemOutput; qwen_unverified: SystemOutput; qwen_verified: SystemOutput };
const frozen = new URL('benchmark/results/m5-held-out/', repo);
const cohort = new URL('benchmark/research-v2/new-cohort/', repo);
const recipients = new URL('benchmark/research-v2/m5-recipient-audit.json', repo);
const qwenConfig = new URL('benchmark/freeze/m5-v1.json', repo);

const outputs = ['classification.json', 'labels.json', 'predictions.json', 'metrics.json', 'errors.jsonl', 'runtime.json', 'field-proofs.json'];
const timed = <T>(operation: () => T) => {
  const start = performance.now();
  const value = operation();
  return { value, ms: performance.now() - start };
};

function revise(documents: SourceDocument[], base: Base, raw?: string) {
  const v2 = timed(() => evaluateResearchV2(documents, { qwenRaw: raw }));
  const deterministic = timed(() => evaluateResearchV2(documents));
  const ablation = timed(() => evaluateResearchV2(documents, { qwenRaw: raw, enforceCompleteness: false }));
  return { systems: { frozen_rules: base.rule_only, frozen_classifier: base.complete, frozen_qwen_alone: base.qwen_unverified, frozen_qwen_verified: base.qwen_verified,
    v2_rules: deterministic.value, v2_hybrid: v2.value, v2_without_completeness: ablation.value },
  time: { v2RulesMs: deterministic.ms, v2HybridVerificationMs: v2.ms, withoutCompletenessMs: ablation.ms },
  fields: v2.value.factProofs };
}

function score(study: Study, labels: PacketLabels[]) {
  const metrics = [], ledger = [];
  for (const name of keys) {
    const key = name === 'frozen_qwen_alone' ? 'qwen_unverified' : 'rule_only';
    const archive = evaluationArchive.parse({ version: 2, model: name, trainingDigest: 'see-frozen-configuration', run: study.label,
      packets: study.packets.map(({ id, documents, systems }) => ({ id, documents, systems: { [key]: systems[name] } })) });
    const result = scoreArchive(archive, labels, study.split);
    const rows = archive.packets.flatMap(({ id, documents, systems }) => auditOutput(systems[key]!, labels.find(({ packetId }) => packetId === id)!, documents, indexPacket(documents)).tasks);
    const readyWithMaterial = rows.filter(({ gold, task }) => gold.expectedState === 'ready_for_review' && task?.status === 'ready_for_review'
      && [gold.date, gold.time, gold.location, gold.phone].some((field) => field != null));
    const represented = readyWithMaterial.filter(({ mismatches }) => mismatches.length === 0).length;
    const materialGoldReady = rows.filter(({ gold }) => gold.expectedState === 'ready_for_review' && [gold.date, gold.time, gold.location, gold.phone].some((field) => field != null)).length;
    const timeRequired = rows.filter(({ gold }) => gold.expectedState === 'ready_for_review' && gold.time != null);
    const timePresentAndCorrect = timeRequired.filter(({ task, gold }) => task?.status === 'ready_for_review' && task.time === gold.time);
    const summary = result.systems[0]!;
    metrics.push({ ...summary, system: name, materialFields: { correctAmongEmittedGoldReady: represented, emittedGoldReadyWithMaterial: readyWithMaterial.length,
      allGoldReadyWithMaterial: materialGoldReady, timePresentAndCorrect: timePresentAndCorrect.length, expectsTime: timeRequired.length } });
    ledger.push(...buildErrorLedger(archive, labels, result).map((row) => ({ ...row, extractor: name })));
  }
  return { report: { dataset: study.label, split: study.split, packets: study.packets.length, systems: metrics }, ledger };
}

async function auditRecipients(labels: PacketLabels[], study: Study) {
  const audit = z.array(z.object({ packetId: z.string(), taskId: z.string(), recipient: z.string(), rationale: z.string() })).parse(await json(recipients));
  return labels.map((packet) => validateBenchmarkLabels({ ...packet, tasks: packet.tasks.map((task) => {
    const edit = audit.find(({ packetId, taskId }) => packetId === packet.packetId && taskId === task.id);
    if (!edit) return task;
    if (task.kind !== 'submit' || task.location !== null || !task.evidence.some(({ quote }) => quote.toLowerCase().includes(edit.recipient.toLowerCase()))) throw new Error(`Invalid source-audited recipient ${packet.packetId}/${task.id}.`);
    return { ...task, location: edit.recipient };
  }) }, study.packets.find(({ id }) => id === packet.packetId)!.documents));
}

async function store(output: URL, study: Study, labels: PacketLabels[], runtime: unknown, fieldProofs: unknown, classification: unknown, sensitivity = false) {
  const { report, ledger } = score(study, labels);
  await writeJson(new URL('classification.json', output), classification);
  await writeJson(new URL('labels.json', output), labels);
  await writeFile(new URL('predictions.json', output), `${JSON.stringify(study)}\n`, { flag: 'wx' });
  await writeJson(new URL('metrics.json', output), report);
  await writeFile(new URL('errors.jsonl', output), ledgerJsonl(ledger), { flag: 'wx' });
  await writeJson(new URL('runtime.json', output), runtime);
  await writeJson(new URL('field-proofs.json', output), fieldProofs);
  if (sensitivity) {
    const supplemental = score(study, await auditRecipients(labels, study));
    await writeJson(new URL('recipient-sensitivity.json', output), { caveat: 'Post-hoc alternate annotation for six explicitly named submission recipients. Original labels and scores remain unchanged.',
      systems: supplemental.report.systems.map(({ system, metrics, materialFields }) => ({ system, metrics, materialFields })) });
  }
  const extra = sensitivity ? ['recipient-sensitivity.json'] : ['attempt.json', 'qwen-traces.jsonl', 'qwen-runtime.json'];
  await writeJson(new URL('integrity.json', output), await fileDigests(output, [...outputs, ...extra]));
  console.log(report.systems.map(({ system, metrics }) => `${system}: ${metrics.retained.numerator}/${metrics.retained.denominator} retained, ${metrics.wrongEligiblePer100.numerator} incorrectly eligible, ${metrics.falseBlocked.numerator} false blocks`).join('\n'));
}

async function development(output: URL) {
  const archive = evaluationArchive.parse(await json(new URL('predictions.json', frozen)));
  const labels = z.array(packetLabels).parse(await json(new URL('labels.json', frozen)));
  const capture = z.object({ runtime: z.unknown(), responses: z.array(heldOutTrace) }).parse(await json(new URL('qwen-capture.json', frozen)));
  const previousRuntime = await json(new URL('runtime.json', frozen));
  const byId = new Map(capture.responses.map((item) => [item.packetId, item]));
  const times = [], fieldProofs = [], results = [];
  for (const { id, documents, systems } of archive.packets) {
    const captured = byId.get(id);
    if (!captured || captured.sourceHash !== hashJson(documents)) throw new Error(`${id}: archived source does not match the raw capture.`);
    const row = revise(documents, systems as Base, captured.failure ? undefined : captured.raw);
    results.push({ id, documents, systems: row.systems });
    times.push({ id, ...row.time, qwenInferenceMs: captured.qwenMs });
    fieldProofs.push({ id, fields: row.fields });
  }
  const study = evaluated.parse({ version: 1, label: 'M5-exposed post-hoc development', split: 'held_out', packets: results });
  await mkdir(output, { recursive: true });
  await store(output, study, labels, { unit: 'ms', historical: previousRuntime.medians, qwen: capture.runtime, packets: times }, fieldProofs,
    { claim: 'post-hoc development on exposed M5 fixtures', originalRun: archive.run, baseline: archive.packets.length, modelInferredAgain: false }, true);
}

const sourceBundle = z.array(z.object({ id: z.string(), scenarioFamily: z.string(), documents: z.array(z.object({ filename: z.string(), template: z.string(), base64: z.string(), sha256: z.string() })).min(1).max(2) })).length(16);

async function fresh(output: URL, paths: string[]) {
  const sealFile = z.object({ inputs: z.record(z.string(), z.object({ sha256: z.string(), bytes: z.number() })), implementation: z.record(z.string(), z.object({ sha256: z.string(), bytes: z.number() })) });
  const seal = sealFile.parse(await json(new URL('seal.json', cohort)));
  assert.deepEqual(await fileDigests(cohort, Object.keys(seal.inputs)), seal.inputs);
  assert.deepEqual(await implementationDigests(Object.keys(seal.implementation)), seal.implementation);
  const prior = z.object({ environment: z.object({ node: z.string(), pdfjs: z.string(), zod: z.string() }), qwen: frozenQwen }).parse(await json(qwenConfig));
  const version = async (name: string) => z.object({ version: z.string() }).parse(await json(new URL(`node_modules/${name}/package.json`, repo))).version;
  if (process.version !== prior.environment.node || await version('pdfjs-dist') !== prior.environment.pdfjs || await version('zod') !== prior.environment.zod) throw new Error('Frozen research runtime mismatch.');
  const engine = await checkQwen(prior.qwen, paths);
  const bundle = sourceBundle.parse(await json(new URL('sources.json', cohort)));
  const packets = [];
  for (const { id, documents: files } of bundle) {
    const inputs = files.map(({ filename, base64, sha256 }) => {
      const bytes = Buffer.from(base64, 'base64');
      if (sha(bytes) !== sha256) throw new Error(`${id}/${filename}: source digest mismatch.`);
      return { filename, bytes };
    });
    const start = performance.now();
    const documents = await parsePacket(inputs);
    packets.push({ id, documents, parserError: null, parseMs: performance.now() - start });
  }
  await mkdir(output);
  await writeJson(new URL('attempt.json', output), { attempt: 1, startedAt: new Date().toISOString(), sourceAndLabelSeal: await fileDigests(cohort, ['seal.json']),
    inferenceRequestsPerPacket: 1, formalScoringAttempts: 1 });
  const qwen = await captureQwen(packets, engine, output);
  await writeJson(new URL('qwen-runtime.json', output), qwen.runtime);
  if (qwen.responses.length !== packets.length) throw new Error('Incomplete pinned Qwen capture.');
  const original = await createLocalModel();
  const timings = [], results = [], fieldProofs = [];
  for (const packet of packets) {
    const { id, documents } = packet;
    const raw = qwen.responses.find(({ packetId }) => packetId === id)!;
    if (raw.sourceHash !== hashJson(documents)) throw new Error(`${id}: Qwen source mismatch.`);
    const rules = timed(() => { const candidates = extractRuleCandidates(documents); return { candidates, ...verifyCandidates(documents, candidates) }; });
    const classifierStart = performance.now();
    const model = predictionSchema.parse(await original.predict(documents, new AbortController().signal));
    const classifier = { candidates: model, ...verifyCandidates(documents, model) };
    const classifierMs = performance.now() - classifierStart;
    const projected = timed(() => raw.failure ? [] : projectQwenResponse(documents, qwenResponseSchema.parse(JSON.parse(raw.raw))));
    const qwenCandidates = projected.value.map(({ verifiedCandidate }) => verifiedCandidate);
    const qwenVerified = timed(() => ({ candidates: qwenCandidates, ...verifyCandidates(documents, qwenCandidates) }));
    const base = { rule_only: rules.value, complete: classifier, qwen_verified: qwenVerified.value,
      qwen_unverified: { candidates: projected.value.map(({ rawCandidate }) => rawCandidate), tasks: projected.value.map(({ rawTask }) => rawTask), findings: [] } };
    const row = revise(documents, base, raw.failure ? undefined : raw.raw);
    results.push({ id, documents, systems: row.systems });
    timings.push({ id, parseMs: packet.parseMs, frozenRulesMs: rules.ms, frozenClassifierMs: classifierMs, frozenQwenVerifyMs: qwenVerified.ms + projected.ms,
      qwenMs: raw.qwenMs, qwenFailure: raw.failure, ...row.time });
    fieldProofs.push({ id, fields: row.fields });
  }
  const study = evaluated.parse({ version: 1, label: 'New sealed v2 synthetic cohort', split: 'held_out', packets: results });
  const labels = z.array(packetLabels).parse(await json(new URL('labels.json', cohort)));
  await store(output, study, labels, { unit: 'ms', node: process.version, peakWorkingSetMiB: process.resourceUsage().maxRSS / 1024, packets: timings }, fieldProofs,
    { claim: 'first evaluation on new, source-disjoint synthetic cohort', provenance: 'Codex-authored and separately source-audited stages, no independent or clinical reviewer', engine: prior.qwen.model });
}

async function verify(output: URL) {
  const integrity = z.record(z.string(), z.object({ sha256: z.string(), bytes: z.number() })).parse(await json(new URL('integrity.json', output)));
  assert.deepEqual(await fileDigests(output, Object.keys(integrity)), integrity);
  const study = evaluated.parse(await json(new URL('predictions.json', output)));
  const labels = z.array(packetLabels).parse(await json(new URL('labels.json', output)));
  const { report, ledger } = score(study, labels);
  assert.deepEqual(report, await json(new URL('metrics.json', output)));
  assert.equal(ledgerJsonl(ledger), await readFile(new URL('errors.jsonl', output), 'utf8'));
  if (integrity['recipient-sensitivity.json']) {
    const sensitivity = score(study, await auditRecipients(labels, study));
    const saved = await json(new URL('recipient-sensitivity.json', output));
    assert.deepEqual(sensitivity.report.systems.map(({ system, metrics, materialFields }) => ({ system, metrics, materialFields })), saved.systems);
  }
  console.log(`Verified ${study.label}, seven configurations and offline error ledger.`);
}

if (import.meta.main) {
  const [command, output, ...paths] = process.argv.slice(2);
  if (!output) throw new Error('Use development|fresh|verify <output-directory> [gguf] [llama-server].');
  const directory = pathToFileURL(resolve(output) + sep);
  if (command === 'development') await development(directory);
  else if (command === 'fresh') await fresh(directory, paths);
  else if (command === 'verify') await verify(directory);
  else throw new Error('Unknown research study operation.');
}
