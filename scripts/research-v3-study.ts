import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { packetLabels } from '../src/benchmark.ts';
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
import { evaluateResearchV3 } from '../src/research-v3/pipeline.ts';
import { ledgerJsonl } from './development-artifacts.ts';
import { fileDigests, hashJson, json, repo, sha, writeJson } from './held-out-inputs.ts';
import { captureQwen, checkQwen, frozenQwen, heldOutTrace } from './held-out-qwen.ts';
import { auditOutput } from './m5-loss-audit.ts';
import { implementationDigests } from './research-v2-cohort.ts';

const legacySystems = ['frozen_rules', 'frozen_classifier', 'frozen_qwen_alone', 'frozen_qwen_verified', 'v2_rules', 'v2_hybrid'] as const;
const systems = [...legacySystems, 'v3_rules', 'v3_hybrid'] as const;
const scenarioPacket = z.object({ id: z.string(), documents: sourceDocumentSchema.array() });
const priorArchive = z.object({ packets: z.array(scenarioPacket.extend({ systems: z.record(z.string(), systemOutput) })) });
const studySchema = z.object({ version: z.literal(1), dataset: z.enum(['exposed-m55-posthoc', 'sealed-m56-new-cohort']), packets: z.array(scenarioPacket.extend({ systems: z.record(z.enum(systems), systemOutput) })) });
const digestSchema = z.record(z.string(), z.object({ sha256: z.string(), bytes: z.number() }));
const bundle = z.array(z.object({ id: z.string(), documents: z.array(z.object({ filename: z.string(), base64: z.string(), sha256: z.string() })) })).length(18);
type Study = z.infer<typeof studySchema>;
type Baselines = Record<typeof legacySystems[number], SystemOutput>;
const original = new URL('benchmark/freeze/m5-v1.json', repo);
const m55 = new URL('benchmark/results/m55-new-cohort/', repo);
const cohort = new URL('benchmark/research-v3/cohort/', repo);
const savedFiles = ['classification.json', 'metrics.json', 'labels.json', 'predictions.json', 'errors.jsonl', 'context-decisions.json', 'runtime.json'];

function timed<T>(operation: () => T) {
  const start = performance.now();
  const value = operation();
  return { value, ms: performance.now() - start };
}

const readTraces = (raw: string) => raw.split(/\r?\n/).filter(Boolean).map((line) => heldOutTrace.parse(JSON.parse(line)));

function v3Pair(documents: SourceDocument[], raw?: string) {
  const rules = timed(() => evaluateResearchV3(documents));
  const hybrid = timed(() => evaluateResearchV3(documents, { qwenRaw: raw }));
  return { rules, hybrid, contexts: { rules: rules.value.contextDecisions, hybrid: hybrid.value.contextDecisions,
    rejectedQwen: hybrid.value.rejected } };
}

function derived(study: Study, labels: PacketLabels[]) {
  const ledger = [], scores = [];
  for (const system of systems) {
    const key = system === 'frozen_qwen_alone' ? 'qwen_unverified' : 'rule_only';
    const archive = evaluationArchive.parse({ version: 2, model: system, trainingDigest: 'M5 pins', run: study.dataset,
      packets: study.packets.map(({ id, documents, systems: runs }) => ({ id, documents, systems: { [key]: runs[system] } })) });
    const result = scoreArchive(archive, labels, 'held_out');
    const rows = archive.packets.flatMap(({ id, documents, systems: runs }) => auditOutput(runs[key]!, labels.find(({ packetId }) => packetId === id)!, documents, indexPacket(documents)).tasks);
    const summary = result.systems[0]!;
    const material = ['date', 'time', 'phone', 'location'] as const;
    const materialOmissions = Object.fromEntries(material.map((field) => {
      const relevant = rows.filter(({ gold }) => gold[field] != null);
      const emitted = relevant.filter(({ task }) => task?.status === 'ready_for_review');
      return [field, { omittedAmongReadyOutputs: emitted.filter(({ task }) => task?.[field] === null).length, eligibleOutputWithGoldField: emitted.length,
        goldAssertionsWithField: relevant.length, alteredAmongReadyOutputs: emitted.filter(({ mismatches, task }) => task?.[field] != null && mismatches.some(([key]) => key === field)).length }];
    }));
    scores.push({ ...summary, system, affectedPackets: summary.rows.filter(({ handoff }) => handoff.wrongEligible > 0).length, materialOmissions });
    ledger.push(...buildErrorLedger(archive, labels, result).map((row) => ({ ...row, extractor: system })));
  }
  const primary = scores.find(({ system }) => system === 'v3_rules')!.metrics;
  const comparator = scores.find(({ system }) => system === 'v2_rules')!.metrics;
  const difference = { wrongEvents: primary.wrongEligiblePer100.numerator - comparator.wrongEligiblePer100.numerator, retained: primary.retained.numerator - comparator.retained.numerator };
  return { report: { dataset: study.dataset, packets: study.packets.length, systems: scores, difference,
    advancement: study.dataset === 'sealed-m56-new-cohort' ? difference.wrongEvents <= -1 && difference.retained >= -1 : null }, ledger };
}

async function archive(output: URL, study: Study, labels: PacketLabels[], runtime: unknown, context: unknown, classification: unknown) {
  const { report, ledger } = derived(study, labels);
  await writeJson(new URL('classification.json', output), classification);
  await writeJson(new URL('labels.json', output), labels);
  await writeFile(new URL('predictions.json', output), `${JSON.stringify(study)}\n`, { flag: 'wx' });
  await writeJson(new URL('metrics.json', output), report);
  await writeFile(new URL('errors.jsonl', output), ledgerJsonl(ledger), { flag: 'wx' });
  await writeJson(new URL('context-decisions.json', output), context);
  await writeJson(new URL('runtime.json', output), runtime);
  const listed = study.dataset === 'sealed-m56-new-cohort' ? [...savedFiles, 'attempt.json', 'qwen-traces.jsonl', 'qwen-runtime.json'] : savedFiles;
  await writeJson(new URL('integrity.json', output), await fileDigests(output, listed));
  console.log(report.systems.map(({ system, metrics }) => `${system}: ${metrics.retained.numerator}/${metrics.retained.denominator} retained, ${metrics.wrongEligiblePer100.numerator} incorrectly eligible, ${metrics.falseBlocked.numerator} false blocks`).join('\n'));
  console.log(`Prespecified advancement: ${report.advancement ?? 'not applied on exposed data'}.`);
}

async function exposed(output: URL) {
  const names = ['predictions.json', 'labels.json', 'qwen-traces.jsonl', 'runtime.json'] as const;
  const [old, rawLabels, tracesText, priorTime] = await Promise.all([
    json(new URL(names[0], m55)), json(new URL(names[1], m55)), readFile(new URL(names[2], m55), 'utf8'), json(new URL(names[3], m55)),
  ]);
  const saved = priorArchive.parse(old);
  const labels = z.array(packetLabels).parse(rawLabels);
  const traces = new Map(readTraces(tracesText).map((row) => [row.packetId, row]));
  const context = [], timings = [], packets = [];
  for (const packet of saved.packets) {
    const captured = traces.get(packet.id);
    if (!captured || hashJson(packet.documents) !== captured.sourceHash) throw new Error(`${packet.id}: archived source mismatch.`);
    const compared = v3Pair(packet.documents, captured.failure ? undefined : captured.raw);
    const baseline = Object.fromEntries(legacySystems.map((system) => [system, packet.systems[system]!])) as Baselines;
    packets.push({ id: packet.id, documents: packet.documents, systems: { ...baseline, v3_rules: compared.rules.value, v3_hybrid: compared.hybrid.value } });
    timings.push({ id: packet.id, v3RulesMs: compared.rules.ms, v3HybridMs: compared.hybrid.ms, qwenMs: captured.qwenMs });
    context.push({ id: packet.id, ...compared.contexts });
  }
  await mkdir(output);
  await archive(output, studySchema.parse({ version: 1, dataset: 'exposed-m55-posthoc', packets }), labels, { prior: priorTime, packets: timings }, context,
    { claim: 'post-hoc development on exposed M5.5 sources; preserved earlier predictions and raw Qwen capture', inferenceRerun: false });
}

async function fresh(output: URL, paths: string[]) {
  const seal = z.object({ inputs: digestSchema, implementation: digestSchema, referenceHash: z.string() }).parse(await json(new URL('seal.json', cohort)));
  assert.deepEqual(await fileDigests(cohort, Object.keys(seal.inputs)), seal.inputs);
  assert.deepEqual(await implementationDigests(Object.keys(seal.implementation)), seal.implementation);
  const config = z.object({ qwen: frozenQwen, environment: z.object({ node: z.string(), pdfjs: z.string(), zod: z.string() }), classifier: z.object({ trainingDigest: z.string() }) }).parse(await json(original));
  const version = async (name: string) => z.object({ version: z.string() }).parse(await json(new URL(`node_modules/${name}/package.json`, repo))).version;
  if (process.version !== config.environment.node || await version('pdfjs-dist') !== config.environment.pdfjs || await version('zod') !== config.environment.zod) throw new Error('Pinned environment mismatch.');
  const engine = await checkQwen(config.qwen, paths);
  const inputs = bundle.parse(await json(new URL('sources.json', cohort)));
  const parsed = [];
  for (const { id, documents } of inputs) {
    const ready = documents.map(({ filename, base64, sha256 }) => {
      const bytes = Buffer.from(base64, 'base64');
      if (sha(bytes) !== sha256) throw new Error(`${id}/${filename}: altered source bytes.`);
      return { filename, bytes };
    });
    const start = performance.now();
    const source = await parsePacket(ready);
    parsed.push({ id, documents: source, parseMs: performance.now() - start, parserError: null });
  }
  if (hashJson(parsed.map(({ id, documents }) => ({ id, documents }))) !== seal.referenceHash) throw new Error('Parsed sources differ from the sealed label references.');
  await mkdir(output);
  await writeJson(new URL('attempt.json', output), { captureAttempt: 1, formalScoreAttempt: 1, startedAt: new Date().toISOString(),
    sourceAndLabelSeal: await fileDigests(cohort, ['seal.json']), requestsPerPacket: 1 });
  const qwen = await captureQwen(parsed, engine, output);
  if (qwen.responses.length !== parsed.length) throw new Error('Incomplete pinned Qwen capture.');
  await writeJson(new URL('qwen-runtime.json', output), qwen.runtime);
  const model = await createLocalModel();
  if (model.trainingDigest !== config.classifier.trainingDigest) throw new Error('Frozen classifier training set mismatch.');
  const signal = new AbortController().signal;
  const context = [], timings = [], packets = [];
  for (const item of parsed) {
    const { id, documents } = item;
    const response = qwen.responses.find((row) => row.packetId === id)!;
    if (hashJson(documents) !== response.sourceHash) throw new Error(`${id}: Qwen response source mismatch.`);
    const rules = timed(() => { const candidates = extractRuleCandidates(documents); return { candidates, ...verifyCandidates(documents, candidates) }; });
    const classifierStart = performance.now();
    const proposed = predictionSchema.parse(await model.predict(documents, signal));
    const classifier = { candidates: proposed, ...verifyCandidates(documents, proposed) };
    const classifierMs = performance.now() - classifierStart;
    const raw = response.failure ? undefined : response.raw;
    const qwenVerifyStart = performance.now();
    const projected = raw === undefined ? [] : projectQwenResponse(documents, qwenResponseSchema.parse(JSON.parse(raw)));
    const verified = projected.map((row) => row.verifiedCandidate);
    const verification = { candidates: verified, ...verifyCandidates(documents, verified) };
    const qwenVerificationMs = performance.now() - qwenVerifyStart;
    const v2 = timed(() => evaluateResearchV2(documents));
    const v2Hybrid = timed(() => evaluateResearchV2(documents, { qwenRaw: raw }));
    const v3 = v3Pair(documents, raw);
    packets.push({ id, documents, systems: { frozen_rules: rules.value, frozen_classifier: classifier, frozen_qwen_verified: verification,
      frozen_qwen_alone: { candidates: projected.map(({ rawCandidate }) => rawCandidate), findings: [], tasks: projected.map(({ rawTask }) => rawTask) },
      v2_rules: v2.value, v2_hybrid: v2Hybrid.value, v3_rules: v3.rules.value, v3_hybrid: v3.hybrid.value } });
    context.push({ id, ...v3.contexts });
    timings.push({ id, parseMs: item.parseMs, frozenRulesMs: rules.ms, frozenClassifierMs: classifierMs, qwenVerificationMs, qwenMs: response.qwenMs,
      qwenFailure: response.failure, v2RulesMs: v2.ms, v2HybridMs: v2Hybrid.ms, v3RulesMs: v3.rules.ms, v3HybridMs: v3.hybrid.ms });
  }
  const labels = z.array(packetLabels).length(18).parse(await json(new URL('labels.json', cohort)));
  await archive(output, studySchema.parse({ version: 1, dataset: 'sealed-m56-new-cohort', packets }), labels,
    { unit: 'ms', node: process.version, peakWorkingSetMiB: process.resourceUsage().maxRSS / 1024, packets: timings }, context,
    { claim: 'first frozen evaluation on 18 new synthetic packets', labelProvenance: 'developer and AI-assisted, provisional, source-audited before inference', protocol: 'docs/m56-preregistration.md' });
}

async function verify(output: URL) {
  const digests = digestSchema.parse(await json(new URL('integrity.json', output)));
  assert.deepEqual(await fileDigests(output, Object.keys(digests)), digests);
  const study = studySchema.parse(await json(new URL('predictions.json', output)));
  const labels = z.array(packetLabels).parse(await json(new URL('labels.json', output)));
  const { report, ledger } = derived(study, labels);
  assert.deepEqual(report, await json(new URL('metrics.json', output)));
  assert.equal(ledgerJsonl(ledger), await readFile(new URL('errors.jsonl', output), 'utf8'));
  console.log(`Reproduced ${study.dataset} metrics for eight configurations and the error ledger offline.`);
}

if (import.meta.main) {
  const [command, directory, ...paths] = process.argv.slice(2);
  if (!directory) throw new Error('Use exposed|fresh|verify <output-dir> [gguf] [llama-server].');
  const output = pathToFileURL(resolve(directory) + sep);
  if (command === 'exposed') await exposed(output);
  else if (command === 'fresh') await fresh(output, paths);
  else if (command === 'verify') await verify(output);
  else throw new Error('Unknown M5.6 study command.');
}
