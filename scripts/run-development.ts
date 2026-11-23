import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { assertGroupDisjoint } from '../src/benchmark.ts';
import { predictionSchema, sourceDocumentSchema } from '../src/contracts.ts';
import type { Candidate, SourceDocument, VerifiedTask } from '../src/contracts.ts';
import { parsePacket, resolveEvidence } from '../src/documents.ts';
import { buildErrorLedger } from '../src/error-ledger.ts';
import { evaluationArchive, scoreArchive } from '../src/evaluation.ts';
import { extractRuleCandidates, verifyHybrid } from '../src/hybrid.ts';
import { recognizeInstruction } from '../src/logistics.ts';
import { classifierConfiguration, createLocalModel } from '../src/model.ts';
import { indexPacket } from '../src/packet-context.ts';
import { verifyCandidates } from '../src/pipeline.ts';
import { projectQwenResponse, qwenResponseSchema } from '../src/qwen-projection.ts';
import { anchorKey } from '../src/reconcile.ts';
import { hashJson, qwenCaptureSchema } from './capture-development-qwen.ts';
import { artifactIntegrity, artifactJson, ledgerJsonl } from './development-artifacts.ts';
import { fixtureInputs, fixtureLabels, loadDevelopmentAudit, loadDevelopmentFixtures } from './development-corpus.ts';

const repo = new URL('../', import.meta.url);
const output = new URL('artifacts/local/m4-development/', repo);
const capturePath = 'benchmark/development/qwen-m4-capture.json';
const fixtures = await loadDevelopmentFixtures(true);
const inputAudit = await loadDevelopmentAudit(fixtures);
const qwen = qwenCaptureSchema.parse(JSON.parse(await readFile(new URL(capturePath, repo), 'utf8')));
const responses = new Map(qwen.responses.map((item) => [item.packetId, item]));
if (fixtures.length !== 24 || responses.size !== fixtures.length || fixtures.some(({ id }) => !responses.has(id))) {
  throw new Error('The capture and audited development corpus must contain the same 24 packets.');
}

function drafts(documents: SourceDocument[], candidates: Candidate[]): VerifiedTask[] {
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

const trained = performance.now();
const original = await createLocalModel();
const normalized = await createLocalModel('normalized');
const modelTrainingMs = performance.now() - trained;
const labels = [];
const corpus = [];
const packets = [];
const timingKeys = ['parseMs', 'ruleExtractMs', 'ruleVerifyMs', 'classifierExtractMs', 'classifierVerifyMs', 'hybridExtractMs', 'hybridVerifyMs', 'qwenMs', 'qwenVerifyMs'] as const;
const runtimes: Array<Record<typeof timingKeys[number], number> & {
  packetId: string; qwenFailure: 'runtime' | 'malformed' | null; qwenFailureMessage: string | null; qwenRunId: string;
}> = [];
const reattachments = [];
const signal = new AbortController().signal;
for (const fixture of fixtures) {
  const parseStart = performance.now();
  const documents = sourceDocumentSchema.array().parse(await parsePacket(fixtureInputs(fixture)));
  const parseMs = performance.now() - parseStart;
  const response = responses.get(fixture.id)!;
  if (hashJson(documents) !== response.sourceHash) throw new Error(`${fixture.id}: saved Qwen input differs from the current parsed source.`);
  const gold = fixtureLabels(fixture, documents, inputAudit.packets[fixture.id]!);
  labels.push(gold);
  corpus.push({
    packetId: fixture.id, split: gold.split, scenarioFamily: gold.scenarioFamily, sourceTemplateFamilies: gold.sourceTemplateFamilies,
    documents: documents.map(({ filename, digest, format, pages }) => ({ filename, sha256: digest, format, pages })),
    sourceHash: response.sourceHash, labelReview: gold.review, auditNote: inputAudit.packets[fixture.id]!.note,
  });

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

  const verifiedStart = performance.now();
  const qwenProposals = response.failure ? [] : projectQwenResponse(documents, qwenResponseSchema.parse(JSON.parse(response.raw)));
  const verified = qwenProposals.map(({ verifiedCandidate }) => verifiedCandidate);
  const qwenVerified = verifyCandidates(documents, verified);
  const qwenVerifyMs = performance.now() - verifiedStart;
  reattachments.push(...qwenProposals.flatMap(({ reattachment }) => reattachment ? [{ packetId: fixture.id, ...reattachment }] : []));

  const qwenRawTasks = qwenProposals.map(({ rawTask }) => rawTask);
  packets.push({ id: fixture.id, documents, systems: {
    rule_only: { ...rule, preGateTasks: drafts(documents, rules) },
    complete: { ...complete, preGateTasks: drafts(documents, classifier) },
    qwen_unverified: { candidates: qwenProposals.map(({ rawCandidate }) => rawCandidate), tasks: qwenRawTasks, findings: [] },
    qwen_verified: { candidates: verified, ...qwenVerified, preGateTasks: qwenRawTasks },
    hybrid_verified: { ...hybrid, preGateTasks: drafts(documents, hybrid.candidates) },
  } });
  runtimes.push({ packetId: fixture.id, parseMs, ruleExtractMs, ruleVerifyMs, classifierExtractMs, classifierVerifyMs,
    hybridExtractMs, hybridVerifyMs, qwenMs: response.qwenMs, qwenVerifyMs, qwenFailure: response.failure,
    qwenFailureMessage: response.failureMessage, qwenRunId: response.runId });
}

assertGroupDisjoint(labels);
const archive = evaluationArchive.parse({ version: 2, run: 'm4-development-24-v1', model: qwen.model, trainingDigest: original.trainingDigest, packets });
const report = scoreArchive(archive, labels, 'development');
const ledger = buildErrorLedger(archive, labels, report);
const lock = JSON.parse(await readFile(new URL('package-lock.json', repo), 'utf8'));
const pinFiles = [
  'src/benchmark.ts', 'src/contracts.ts', 'src/documents.ts', 'src/evaluation.ts', 'src/hybrid.ts', 'src/logistics.ts', 'src/model.ts',
  'src/packet-context.ts', 'src/pipeline.ts', 'src/qwen-projection.ts', 'src/reconcile.ts', 'src/error-ledger.ts', 'scripts/development-corpus.ts',
  'scripts/run-development.ts', 'scripts/run-qwen.ts', 'package-lock.json', 'benchmark/model/training-v1.json', 'benchmark/development/audit-v2.json', capturePath,
];
const implementationPins = Object.fromEntries(await Promise.all(pinFiles.map(async (path) => [path,
  createHash('sha256').update((await readFile(new URL(path, repo), 'utf8')).replaceAll('\r\n', '\n')).digest('hex'),
])));
const configuration = {
  run: archive.run, split: 'development', systems: {
    rule_only: 'indexed-logistics-rules-v2 + deterministic-verifier-v2',
    complete: 'original-local-softmax-v1 + deterministic-verifier-v2',
    qwen_unverified: 'captured-qwen-exact-attempts + permissive-projection',
    qwen_verified: 'captured-qwen + unique ASCII case and adjacent full-line reattachment + deterministic-verifier-v2',
    hybrid_verified: 'indexed-logistics-rules-v2 + local-softmax-v1-normalized-input + deterministic-verifier-v2 + source-claim-dispute-hold',
  },
  applicationDefault: 'original-local-softmax-v1', classifier: { ...classifierConfiguration, trainingDigest: original.trainingDigest },
  qwen: { model: qwen.model, runs: qwen.runs, responseSource: capturePath, networkRequiredForReplay: false },
  environment: { node: process.version, os: process.platform, arch: process.arch, cpu: cpus()[0]?.model ?? null,
    logicalProcessors: availableParallelism(), systemRamMiB: Math.round(totalmem() / 2 ** 20),
    pdfjs: lock.packages['node_modules/pdfjs-dist'].version, zod: lock.packages['node_modules/zod'].version },
  implementationPins,
};

const median = (values: number[]) => {
  const ordered = values.toSorted((a, b) => a - b);
  return (ordered[Math.floor((ordered.length - 1) / 2)]! + ordered[Math.floor(ordered.length / 2)]!) / 2;
};
const runtime = {
  unit: 'milliseconds', modelTrainingMs, nodePeakWorkingSetMiB: process.resourceUsage().maxRSS / 1024,
  medians: Object.fromEntries(timingKeys.map((key) => [key, median(runtimes.map((row) => row[key]))])),
  qwenMalformed: runtimes.filter(({ qwenFailure }) => qwenFailure === 'malformed').length,
  qwenRuntimeFailures: runtimes.filter(({ qwenFailure }) => qwenFailure === 'runtime').length,
  qwenPackets: runtimes.length, qwenRuns: qwen.runs, packets: runtimes,
};

await mkdir(output, { recursive: true });
const artifacts = {
  'configuration.json': artifactJson(configuration), 'corpus.json': artifactJson(corpus), 'labels.json': artifactJson(labels),
  'predictions.json': `${JSON.stringify(archive)}\n`, 'metrics.json': artifactJson(report), 'errors.jsonl': ledgerJsonl(ledger),
  'runtime.json': artifactJson(runtime), 'quote-reattachments.json': artifactJson(reattachments),
};
await Promise.all(Object.entries(artifacts).map(([filename, content]) => writeFile(new URL(filename, output), content, 'utf8')));
await writeFile(new URL('integrity.json', output), artifactJson(await artifactIntegrity(output)));
for (const { system, metrics } of report.systems) {
  console.log(`${system}: retained ${metrics.retained.numerator}/${metrics.retained.denominator}, unsafe eligible ${metrics.wrongEligiblePer100.numerator}/${metrics.wrongEligiblePer100.denominator} packets, exact citations ${metrics.citationValidity.numerator}/${metrics.citationValidity.denominator}.`);
}
console.log(`Wrote ${packets.length} packet predictions and ${ledger.length} error records to artifacts/local/m4-development.`);
