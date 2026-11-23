import { deepStrictEqual } from 'node:assert';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { packetLabels } from '../src/benchmark.ts';
import type { Candidate, SourceDocument, VerifiedTask } from '../src/contracts.ts';
import { predictionSchema, sourceDocumentSchema } from '../src/contracts.ts';
import { resolveEvidence } from '../src/documents.ts';
import { buildErrorLedger } from '../src/error-ledger.ts';
import { evaluationArchive, scoreArchive } from '../src/evaluation.ts';
import { extractRuleCandidates, verifyHybrid } from '../src/hybrid.ts';
import { recognizeInstruction } from '../src/logistics.ts';
import { createLocalModel } from '../src/model.ts';
import { indexPacket } from '../src/packet-context.ts';
import { verifyCandidates } from '../src/pipeline.ts';
import { projectQwenResponse, qwenResponseSchema } from '../src/qwen-projection.ts';
import { anchorKey } from '../src/reconcile.ts';
import { artifactJson, ledgerJsonl } from './development-artifacts.ts';
import { describeHeldOut } from './held-out-analysis.ts';
import { archivePath, cohort, fileDigests, hashJson, json, loadInputs, manifestSchema, readPackets, repo, sha, writeJson } from './held-out-inputs.ts';
import { captureQwen, checkQwen, frozenQwen, heldOutTrace } from './held-out-qwen.ts';

const names = ['rule_only', 'complete', 'qwen_unverified', 'qwen_verified', 'hybrid_verified'] as const;
const timingKeys = ['parseMs', 'ruleExtractMs', 'ruleVerifyMs', 'ruleTotalMs', 'classifierExtractMs', 'classifierVerifyMs', 'classifierTotalMs',
  'hybridExtractMs', 'hybridVerifyMs', 'hybridTotalMs', 'qwenMs', 'qwenVerifyMs'] as const;
const configPath = 'benchmark/freeze/m5-v1.json';
const proof = z.record(z.string(), z.strictObject({ sha256: z.string(), bytes: z.number() }));
const configSchema = z.looseObject({ run: z.literal('m5-held-out-30-v1'), sourceCommit: z.string(), qwen: frozenQwen, implementationPins: z.record(z.string(), z.string()),
  environment: z.object({ node: z.string(), pdfjs: z.string(), zod: z.string() }), classifier: z.object({ trainingDigest: z.string() }),
  scoring: z.object({ policy: z.string(), policySha256: z.string(), bootstrap: z.object({ seed: z.number(), replicates: z.number() }) }),
});
const sealSchema = z.looseObject({ metadata: proof, frozenConfiguration: proof, parsedSources: z.string(), beforeInference: z.literal(true) });

const captureFiles = ['configuration.json', 'seal.json', 'corpus.json', 'sources.json', 'predictions.json', 'runtime.json', 'qwen-capture.json', 'qwen-traces.jsonl', 'quote-reattachments.json', 'capture-attempt.json'];
const scoreFiles = [...captureFiles, 'labels.json', 'label-provenance.md', 'source-overlap.json', 'scoring-attempt.json', 'metrics.json', 'analysis.json', 'errors.jsonl'];
const repoPath = (path: string) => new URL(path, repo);
const readRepo = (path: string) => readFile(repoPath(path), 'utf8');

async function checkFrozenSystem() {
  const config = configSchema.parse(await json(repoPath(configPath)));
  const canonical = async (path: string) => sha((await readRepo(path)).replaceAll('\r\n', '\n'));
  for (const [path, digest] of Object.entries(config.implementationPins)) {
    if (await canonical(path) !== digest) throw new Error(`Frozen implementation mismatch: ${path}`);
  }
  if (await canonical(config.scoring.policy) !== config.scoring.policySha256) throw new Error('Preregistered scoring policy changed.');
  const packageVersion = async (name: string) => z.object({ version: z.string() }).parse(await json(repoPath(`node_modules/${name}/package.json`))).version;
  if (process.version !== config.environment.node || await packageVersion('pdfjs-dist') !== config.environment.pdfjs || await packageVersion('zod') !== config.environment.zod) {
    throw new Error('Use the frozen runtime and dependency versions.');
  }
  return config;
}

async function verifySeal() {
  const seal = sealSchema.parse(await json(new URL('seal.json', cohort)));
  deepStrictEqual(await fileDigests(cohort, Object.keys(seal.metadata)), seal.metadata);
  deepStrictEqual(await fileDigests(repo, Object.keys(seal.frozenConfiguration)), seal.frozenConfiguration);
  return seal;
}

function drafts(documents: SourceDocument[], candidates: Candidate[]): VerifiedTask[] {
  // The archived M4 draft projection is used for the same pre-gate comparison.
  const instructions = new Map(indexPacket(documents).instructions.map((row) => [anchorKey(row.anchor), row]));
  return candidates.map((candidate, index) => {
    const line = resolveEvidence(documents, candidate.evidence);
    const parsed = line && recognizeInstruction(line.text);
    const linked = line && instructions.get(anchorKey(candidate.evidence));
    const interpreted = parsed || linked;
    return {
      id: `proposal-${index}`, kind: candidate.kind, target: interpreted?.target ?? candidate.evidence.quote,
      description: candidate.evidence.quote, visitId: linked ? linked.visitId : null, date: candidate.date, phone: candidate.phone,
      location: parsed ? parsed.location : null, time: parsed ? parsed.time : null, evidence: [candidate.evidence], status: 'ready_for_review',
    };
  });
}

const median = (nums: number[]) => {
  if (!nums.length) return null;
  const ordered = nums.toSorted((a, b) => a - b);
  return (ordered[Math.floor((nums.length - 1) / 2)]! + ordered[Math.floor(nums.length / 2)]!) / 2;
};

async function capture(directory: URL, paths: string[]) {
  const attempt = Number(process.env.CARERELAY_CAPTURE_ATTEMPT ?? 1);
  if (!Number.isInteger(attempt) || attempt < 1) throw new Error('Capture attempt must be a positive integer.');
  const config = await checkFrozenSystem();
  const seal = await verifySeal();
  const manifest = manifestSchema.parse(await json(new URL('manifest.json', cohort)));
  const local = await checkQwen(config.qwen, paths);
  // A reference transcription is used only for evidence validation if a supported input cannot parse.
  const refs = z.array(z.object({ id: z.string(), documents: z.array(sourceDocumentSchema) })).parse(await json(new URL('source-reference.json', cohort)));
  if (hashJson(refs) !== seal.parsedSources) throw new Error('Source reference differs from its seal.');
  const packets = await readPackets(manifest, new Map(refs.map(({ id, documents }) => [id, documents])));
  for (const { id, documents, parserError } of packets) {
    if (!parserError && hashJson(documents) !== hashJson(refs.find((item) => item.id === id)?.documents)) throw new Error(`${id}: parse drift from sealed fixture.`);
  }
  await mkdir(directory);
  await writeJson(new URL('capture-attempt.json', directory), { run: config.run, attempt, startedAt: new Date().toISOString(), algorithmSourceCommit: config.sourceCommit,
    sourceAndLabelSeal: await fileDigests(cohort, ['seal.json']), qwenRequestsPerReadablePacket: 1 });
  const qwen = await captureQwen(packets, local, directory);
  await writeJson(new URL('qwen-capture.json', directory), qwen);

  const trained = performance.now();
  const original = await createLocalModel();
  const normalized = await createLocalModel('normalized');
  const modelTrainingMs = performance.now() - trained;
  if (original.trainingDigest !== config.classifier.trainingDigest || normalized.trainingDigest !== original.trainingDigest) throw new Error('Classifier training digest mismatch.');
  const responses = new Map(qwen.responses.map((trace) => [trace.packetId, heldOutTrace.parse(trace)]));
  if (responses.size !== packets.filter(({ parserError }) => !parserError).length) throw new Error('The Qwen capture must cover each readable packet once.');
  const output = [];
  const timings: Array<Partial<Record<typeof timingKeys[number], number>> & { packetId: string; parserError: string | null;
    qwenFailure?: z.infer<typeof heldOutTrace>['failure']; qwenFailureMessage?: string | null }> = [];
  const reattachments = [];
  const signal = new AbortController().signal;
  for (const { id, documents, parserError, parseMs } of packets) {
    if (parserError) {
      output.push({ id, documents, systems: Object.fromEntries(names.map((name) => [name, { candidates: [], findings: [], tasks: [] }])) });
      timings.push({ packetId: id, parserError, parseMs });
      continue;
    }
    const startRules = performance.now();
    const rules = extractRuleCandidates(documents);
    const ruleExtractMs = performance.now() - startRules;
    const rule = { candidates: rules, ...verifyCandidates(documents, rules) };
    const ruleVerifyMs = performance.now() - startRules - ruleExtractMs;
    const classifierStart = performance.now();
    const classifier = predictionSchema.parse(await original.predict(documents, signal));
    const classifierExtractMs = performance.now() - classifierStart;
    const complete = { candidates: classifier, ...verifyCandidates(documents, classifier) };
    const classifierVerifyMs = performance.now() - classifierStart - classifierExtractMs;
    const hybridStart = performance.now();
    const optionalModel = predictionSchema.parse(await normalized.predict(documents, signal));
    const hybridExtractMs = performance.now() - hybridStart + ruleExtractMs;
    const hybridVerifyStart = performance.now();
    const hybrid = verifyHybrid(documents, rules, optionalModel);
    const hybridVerifyMs = performance.now() - hybridVerifyStart;
    const response = responses.get(id);
    if (!response || response.sourceHash !== hashJson(documents)) throw new Error(`${id}: missing or mismatched Qwen capture.`);
    const verifiedStart = performance.now();
    const qwenProposals = response.failure ? [] : projectQwenResponse(documents, qwenResponseSchema.parse(JSON.parse(response.raw)));
    const verified = qwenProposals.map(({ verifiedCandidate }) => verifiedCandidate);
    const qwenVerified = verifyCandidates(documents, verified);
    const qwenVerifyMs = performance.now() - verifiedStart;
    reattachments.push(...qwenProposals.flatMap(({ reattachment }) => reattachment ? [{ packetId: id, ...reattachment }] : []));
    const qwenRawTasks = qwenProposals.map(({ rawTask }) => rawTask);
    output.push({ id, documents, systems: {
      rule_only: { ...rule, preGateTasks: drafts(documents, rules) },
      complete: { ...complete, preGateTasks: drafts(documents, classifier) },
      qwen_unverified: { candidates: qwenProposals.map(({ rawCandidate }) => rawCandidate), tasks: qwenRawTasks, findings: [] },
      qwen_verified: { candidates: verified, ...qwenVerified, preGateTasks: qwenRawTasks },
      hybrid_verified: { ...hybrid, preGateTasks: drafts(documents, hybrid.candidates) },
    } });
    timings.push({ packetId: id, parserError, parseMs, ruleExtractMs, ruleVerifyMs, ruleTotalMs: ruleExtractMs + ruleVerifyMs,
      classifierExtractMs, classifierVerifyMs, classifierTotalMs: classifierExtractMs + classifierVerifyMs, hybridExtractMs, hybridVerifyMs,
      hybridTotalMs: hybridExtractMs + hybridVerifyMs, qwenMs: response.qwenMs, qwenVerifyMs, qwenFailure: response.failure, qwenFailureMessage: response.failureMessage });
  }
  const archive = evaluationArchive.parse({ version: 2, run: config.run, model: config.qwen.model, trainingDigest: original.trainingDigest, packets: output });
  const runtime = { unit: 'milliseconds', modelTrainingMs, nodePeakWorkingSetMiB: process.resourceUsage().maxRSS / 1024,
    host: { platform: process.platform, arch: process.arch, node: process.version, cpu: cpus()[0]?.model, ramMiB: Math.round(totalmem() / 2 ** 20) },
    medians: Object.fromEntries(timingKeys.map((key) => [key, median(timings.flatMap((row) => typeof row[key] === 'number' ? [row[key]] : []))])),
    qwenRequested: qwen.responses.length, qwenMalformed: qwen.responses.filter(({ failure }) => failure === 'malformed').length,
    qwenRuntimeFailures: qwen.responses.filter(({ failure }) => failure === 'runtime').length, qwenRuntime: qwen.runtime, packets: timings };
  const sources = await Promise.all(manifest.packets.map(async (packet) => ({ id: packet.id, documents: (await loadInputs(packet))
    .map(({ filename, bytes }) => ({ filename, base64: Buffer.from(bytes).toString('base64') })) })));
  const data = { 'configuration.json': await readRepo(configPath), 'seal.json': await readFile(new URL('seal.json', cohort), 'utf8'),
    'corpus.json': artifactJson(manifest), 'sources.json': artifactJson(sources), 'predictions.json': `${JSON.stringify(archive)}\n`,
    'quote-reattachments.json': artifactJson(reattachments), 'runtime.json': artifactJson(runtime) };
  await Promise.all(Object.entries(data).map(([name, content]) => writeFile(new URL(name, directory), content, { flag: 'wx' })));
  console.log(`Captured the five systems on ${packets.length} packets. Ground truth has not been scored.`);
}

async function evaluate(directory: URL, config: z.infer<typeof configSchema>) {
  const predictions = evaluationArchive.parse(await json(new URL('predictions.json', directory)));
  if (predictions.run !== config.run || predictions.packets.length !== 30 || predictions.packets.some(({ systems }) => names.some((name) => !systems[name]))) {
    throw new Error('Frozen run must contain all 30 packets and all five systems.');
  }
  const labels = z.array(packetLabels).length(30).parse(await json(new URL('labels.json', directory)));
  const scores = scoreArchive(predictions, labels, 'held_out');
  return { scores, analysis: describeHeldOut(scores, config.scoring.bootstrap), errors: ledgerJsonl(buildErrorLedger(predictions, labels, scores)) };
}

async function score(directory: URL) {
  const config = await checkFrozenSystem();
  const seal = await verifySeal();
  deepStrictEqual(await json(new URL('seal.json', directory)), await json(new URL('seal.json', cohort)));
  await writeJson(new URL('scoring-attempt.json', directory), { attempt: 1, run: config.run, startedAt: new Date().toISOString(),
    algorithmSourceCommit: config.sourceCommit, labelsSha256: seal.metadata['labels.json']!.sha256,
    captureFiles: await fileDigests(directory, captureFiles) });
  for (const [source, output] of [['labels.json', 'labels.json'], ['provenance.md', 'label-provenance.md'], ['source-overlap.json', 'source-overlap.json']] as const) {
    await writeFile(new URL(output, directory), await readFile(new URL(source, cohort)), { flag: 'wx' });
  }
  const { scores, analysis, errors } = await evaluate(directory, config);
  await writeJson(new URL('metrics.json', directory), scores);
  await writeJson(new URL('analysis.json', directory), analysis);
  await writeFile(new URL('errors.jsonl', directory), errors, { flag: 'wx' });
  await writeJson(new URL('integrity.json', directory), await fileDigests(directory, scoreFiles));
  console.log(scores.systems.map(({ system, metrics }) => `${system} · ${metrics.retained.numerator}/${metrics.retained.denominator} retained · ${metrics.wrongEligiblePer100.numerator} incorrectly eligible`).join('\n'));
}

async function verify(directory: URL) {
  const config = await checkFrozenSystem();
  deepStrictEqual(await fileDigests(directory, scoreFiles), proof.parse(await json(new URL('integrity.json', directory))));
  const frozen = sealSchema.parse(await json(new URL('seal.json', directory)));
  deepStrictEqual((await fileDigests(directory, ['configuration.json']))['configuration.json'], frozen.frozenConfiguration[configPath]);
  for (const [saved, source] of [['labels.json', 'labels.json'], ['label-provenance.md', 'provenance.md'], ['source-overlap.json', 'source-overlap.json'], ['corpus.json', 'manifest.json']] as const) {
    deepStrictEqual((await fileDigests(directory, [saved]))[saved], frozen.metadata[source]);
  }
  const manifest = manifestSchema.parse(await json(new URL('corpus.json', directory)));
  const sourceBundle = z.array(z.object({ id: z.string(), documents: z.array(z.object({ filename: z.string(), base64: z.string() })) }))
    .length(30).parse(await json(new URL('sources.json', directory)));
  for (const [index, { id, documents }] of manifest.packets.entries()) {
    const archived = sourceBundle[index]!;
    if (archived.id !== id || archived.documents.length !== documents.length) throw new Error(`${id}: archived source bundle does not match its manifest.`);
    for (const [documentIndex, { filename, bytes, sha256 }] of documents.entries()) {
      const source = archived.documents[documentIndex]!;
      const decoded = Buffer.from(source.base64, 'base64');
      if (source.filename !== filename || decoded.length !== bytes || sha(decoded) !== sha256) throw new Error(`${id}/${filename}: archived source digest mismatch.`);
    }
  }
  const { scores, analysis, errors } = await evaluate(directory, config);
  deepStrictEqual(scores, await json(new URL('metrics.json', directory)));
  deepStrictEqual(analysis, await json(new URL('analysis.json', directory)));
  deepStrictEqual(errors, await readFile(new URL('errors.jsonl', directory), 'utf8'));
  console.log('Verified sealed artifact checksums and reproduced all five systems, grouped intervals, and error ledger offline.');
}

if (import.meta.main) {
  const [command, directoryName, ...paths] = process.argv.slice(2);
  const directory = directoryName ? pathToFileURL(resolve(directoryName) + sep) : archivePath;
  if (command === 'capture' && directoryName) await capture(directory, paths);
  else if (command === 'score' && directoryName) await score(directory);
  else if (command === 'verify') await verify(directory);
  else throw new Error('Use capture <new-attempt-dir>, score <attempt-dir>, or verify [archive-dir].');
}
