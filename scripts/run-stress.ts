import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { z } from 'zod';
import { assertGroupDisjoint, validateBenchmarkLabels } from '../src/benchmark.ts';
import { issueCategories, taskKind } from '../src/contracts.ts';
import type { Candidate, SourceDocument, VerifiedTask } from '../src/contracts.ts';
import { resolveEvidence } from '../src/documents.ts';
import { extractPacket, verifyCandidates } from '../src/pipeline.ts';
import { createLocalModel } from '../src/model.ts';
import { indexPacket } from '../src/packet-context.ts';
import { recognizeInstruction } from '../src/logistics.ts';
import { renderSyntheticPdf } from './synthetic-packets.ts';

const sourceRef = z.tuple([z.number().int().nonnegative(), z.number().int().positive()]);
const stressFixture = z.strictObject({
  id: z.string(), family: z.string(),
  documents: z.array(z.strictObject({ filename: z.string(), lines: z.array(z.string()) })),
  tasks: z.array(z.tuple([
    z.string(), taskKind, z.string(), z.string(), z.string().nullable(), z.string().nullable(), z.string().nullable(), z.array(sourceRef),
  ])),
  findings: z.array(z.tuple([z.string(), z.enum(issueCategories), z.array(z.string()), z.array(sourceRef)])),
  excluded: z.array(z.tuple([z.string(), z.string(), z.array(sourceRef)])).optional(),
});

function projectOnePass(candidate: Candidate, documents: SourceDocument[], index: number): VerifiedTask {
  const line = resolveEvidence(documents, candidate.evidence);
  const guessed = line ? recognizeInstruction(line.text) : undefined;
  return {
    id: `proposal-${index}`, kind: candidate.kind, target: guessed?.target ?? candidate.evidence.quote,
    description: candidate.evidence.quote, visitId: guessed?.visitId ?? null, date: candidate.date, phone: candidate.phone,
    location: guessed?.location ?? null, time: guessed?.time ?? null, evidence: [candidate.evidence], status: 'ready_for_review',
  };
}

const stressPath = new URL('../benchmark/stress/packets.json', import.meta.url);
const expanded = process.argv[2] === '--expanded';
const paths = expanded ? [stressPath, new URL('../benchmark/development/packets.json', import.meta.url)] : [stressPath];
const fixtures = (await Promise.all(paths.map(async (path) => z.array(stressFixture).parse(JSON.parse(await readFile(path, 'utf8')))))).flat();
const model = await createLocalModel();
const outputDirectory = new URL('../artifacts/local/', import.meta.url);
const labels = [];
const packets = [];
for (const fixture of fixtures) {
  const evidence = (references: z.infer<typeof sourceRef>[]) => references.map(([document, line]) => {
    const original = fixture.documents[document];
    const quote = original?.lines[line - 1];
    if (!original || !quote) throw new Error(`${fixture.id}: bad authored evidence reference.`);
    return { filename: original.filename, page: 1, line, start: 0, end: quote.length, quote };
  });
  const inputs = fixture.documents.map(({ filename, lines }) => ({
    filename, bytes: filename.endsWith('.pdf') ? renderSyntheticPdf(lines) : Buffer.from(lines.join('\n'), 'utf8'),
  }));
  const complete = await extractPacket(inputs, model);
  const documents = complete.documents;
  const gold = validateBenchmarkLabels({
    version: 1, packetId: fixture.id, split: 'development', scenarioFamily: fixture.family, templateFamily: `stress:${fixture.family}`,
    review: { status: 'provisional', annotators: [], decisions: [] },
    tasks: fixture.tasks.map(([id, kind, entity, expectedState, date, phone, location, sources]) => ({ id, kind, entity, expectedState, date, phone, location, evidence: evidence(sources) })),
    findings: fixture.findings.map(([type, field, taskIds, sources]) => ({ type, field, taskIds, evidence: evidence(sources), searchedScope: type === 'missing_detail' ? 'All documents in the synthetic packet.' : null })),
    excluded: (fixture.excluded ?? []).map(([id, reason, sources]) => ({ id, reason, evidence: evidence(sources) })),
  }, documents);
  labels.push(gold);

  const ruleCandidates = indexPacket(documents).instructions.map((row) => ({ kind: row.kind, evidence: row.anchor, date: row.inlineDate, phone: row.inlinePhone }));
  const rule = { candidates: ruleCandidates, ...verifyCandidates(documents, ruleCandidates) };
  const raw = complete.candidates.map((candidate, index) => projectOnePass(candidate, documents, index));
  const bypassed = complete.decisions.flatMap((decision) => {
    if (decision.status !== 'rejected') return [];
    const proposal = raw[decision.candidateIndex]!;
    const counterpart = rule.tasks.find((task) => task.kind === proposal.kind && task.evidence.some((ref) => proposal.evidence.some((candidate) => ref.documentId === candidate.documentId && ref.page === candidate.page && ref.line === candidate.line)));
    return [{ ...proposal, status: counterpart?.status ?? proposal.status }];
  });
  packets.push({ id: fixture.id, documents, systems: {
    rule_only: rule,
    one_pass_model: { candidates: complete.candidates, tasks: raw, findings: [] },
    without_evidence_gate: { candidates: complete.candidates, tasks: [...complete.tasks, ...bypassed], findings: complete.findings.filter(({ taskIds }) => taskIds.length > 0) },
    complete: { candidates: complete.candidates, tasks: complete.tasks, findings: complete.findings, decisions: complete.decisions },
  } });
}

assertGroupDisjoint(labels);
await mkdir(outputDirectory, { recursive: true });
const prefix = expanded ? 'expanded' : 'stress';
await writeFile(new URL(`${prefix}-predictions.json`, outputDirectory), `${JSON.stringify({
  version: 1, model: model.name, trainingDigest: model.trainingDigest, run: expanded ? 'development-expanded-v1' : 'development-stress-v1',
  runtime: { node: process.version, platform: process.platform, logicalProcessors: availableParallelism() }, packets,
}, null, 2)}\n`);
await writeFile(new URL(`${prefix}-labels.json`, outputDirectory), `${JSON.stringify(labels, null, 2)}\n`);
console.log(`Saved four systems' predictions and provisional labels for ${packets.length} development packets.`);
