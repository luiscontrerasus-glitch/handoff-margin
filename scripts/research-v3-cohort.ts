import assert from 'node:assert/strict';
import { z } from 'zod';
import { assertGroupDisjoint, packetLabels, validateBenchmarkLabels } from '../src/benchmark.ts';
import { sourceDocumentSchema } from '../src/contracts.ts';
import type { SourceDocument } from '../src/contracts.ts';
import { parsePacket } from '../src/documents.ts';
import { fileDigests, hashJson, json, repo, sha, writeJson } from './held-out-inputs.ts';
import { implementationDigests } from './research-v2-cohort.ts';
import { renderSyntheticPdf } from './synthetic-packets.ts';

const directory = new URL('benchmark/research-v3/cohort/', repo);
const freeze = new URL('benchmark/research-v3/implementation-freeze.json', repo);
const historic = ['m4-development', 'm5-held-out', 'm55-new-cohort'];
const path = (filename: string) => new URL(filename, directory);
const tag = z.string().regex(/^[a-z0-9-]+$/);
const authoring = z.array(z.strictObject({ id: tag, family: tag, documents: z.array(z.strictObject({ filename: z.string().regex(/^[a-z0-9-]+\.(txt|pdf)$/),
  template: tag, lines: z.array(z.string()).min(1), crlf: z.boolean().optional() })).min(1).max(2) })).length(18);
const reference = z.tuple([z.number().int().nonnegative(), z.number().int().positive(), z.number().int().positive()]);
const draftTask = packetLabels.shape.tasks.element.omit({ evidence: true, actionEvidence: true }).extend({ refs: reference.array().min(1), actionRefs: reference.array().optional() });
const draftFinding = packetLabels.shape.findings.element.omit({ evidence: true, searchedScope: true }).extend({ refs: reference.array().min(1) });
const rubric = z.array(z.strictObject({ id: tag, rationale: z.string().min(1), tasks: draftTask.array(), findings: draftFinding.array(),
  excluded: z.array(z.strictObject({ id: tag, reason: z.string().min(1), refs: reference.array().min(1) })), })).length(18);
const savedSources = z.array(z.object({ id: tag, documents: sourceDocumentSchema.array() }));

const tokens = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const shingles = (terms: string[]) => new Set(terms.slice(2).map((word, i) => `${terms[i]} ${terms[i + 1]} ${word}`));
const textOf = (documents: SourceDocument[]) => documents.flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n');
function neighbors(id: string, text: string, prior: { id: string; text: string }[]) {
  const normalized = tokens(text), normalizedHash = sha(normalized.join(' '));
  const terms = shingles(normalized);
  const nearest = prior.map((row) => {
    const other = tokens(row.text);
    if (normalizedHash === sha(other.join(' '))) throw new Error(`${id}: exact normalized duplicate of ${row.id}.`);
    const shingle = shingles(other);
    const overlap = [...terms].filter((term) => shingle.has(term)).length;
    return { id: row.id, jaccard: overlap / (terms.size + shingle.size - overlap || 1) };
  }).toSorted((a, b) => b.jaccard - a.jaccard).slice(0, 3);
  return { id, normalizedHash, nearest, flagged: nearest[0]!.jaccard >= 0.45 };
}

async function build() {
  await json(freeze);
  const design = authoring.parse(await json(path('design.json')));
  const archivePath = (name: string, file: string) => new URL(`benchmark/results/${name}/${file}`, repo);
  const prior = (await Promise.all(historic.map(async (name) => z.object({ packets: savedSources }).parse(await json(archivePath(name, 'predictions.json')))))).flatMap((run) => run.packets);
  const previousLabels = (await Promise.all(historic.map(async (name) => packetLabels.array().parse(await json(archivePath(name, 'labels.json')))))).flat();
  const priorDocuments = prior.flatMap(({ id, documents }) => documents.map((document) => ({ id: `${id}/${document.filename}`, text: textOf([document]), digest: document.digest })));
  const priorPackets = prior.map(({ id, documents }) => ({ id, text: textOf(documents) }));
  const ids = new Set(prior.map(({ id }) => id));
  const groups = new Set(previousLabels.map(({ scenarioFamily }) => scenarioFamily));
  const templates = new Set(previousLabels.flatMap(({ templateFamily, sourceTemplateFamilies }) => [templateFamily, ...(sourceTemplateFamilies ?? [])]));
  const fileHashes = new Set(priorDocuments.map(({ digest }) => digest));
  const packets = [], documents = [], raw = [], sources = [];
  for (const { id, family, documents: sourcesIn } of design) {
    if (ids.has(id) || groups.has(family)) throw new Error(`${id}: repeated packet name or family.`);
    ids.add(id); groups.add(family);
    const files = sourcesIn.map(({ filename, template, lines, crlf }) => {
      if (templates.has(template)) throw new Error(`${id}: repeated source template.`);
      templates.add(template);
      const bytes = Buffer.from(filename.endsWith('.pdf') ? renderSyntheticPdf(lines) : Buffer.from(lines.join(crlf ? '\r\n' : '\n')));
      const hash = sha(bytes);
      if (fileHashes.has(hash)) throw new Error(`${id}: repeated source bytes.`);
      fileHashes.add(hash);
      return { filename, template, bytes, sha256: hash };
    });
    const parsed = await parsePacket(files);
    packets.push(neighbors(id, textOf(parsed), priorPackets));
    documents.push(...parsed.map((document) => neighbors(`${id}/${document.filename}`, textOf([document]), priorDocuments)));
    sources.push({ id, documents: parsed });
    raw.push({ id, family, documents: files.map(({ bytes, ...info }) => ({ ...info, base64: bytes.toString('base64') })) });
  }
  const normalizedHashes = documents.map(({ normalizedHash }) => normalizedHash);
  if (new Set(normalizedHashes).size !== normalizedHashes.length) throw new Error('Repeated normalized text within the new cohort.');
  await writeJson(path('sources.json'), raw);
  await writeJson(path('source-reference.json'), sources);
  await writeJson(path('overlap.json'), { splitChecks: historic, exactMetadataAndByteCollisions: 0, reviewAt: 0.45, score: 'three-token Jaccard', packets, documents });
}

async function seal() {
  const design = authoring.parse(await json(path('design.json')));
  const sources = savedSources.length(18).parse(await json(path('source-reference.json')));
  const answers = rubric.parse(await json(path('annotations.json')));
  const expectedIds = new Set(design.map(({ id }) => id));
  assert.deepEqual(new Set(answers.map(({ id }) => id)), expectedIds);
  const labels = design.map(({ id, family, documents }) => {
    const parsed = sources.find((row) => row.id === id)!.documents;
    const answer = answers.find((item) => item.id === id)!;
    const link = (refs: z.infer<typeof reference>[]) => refs.map(([d, page, line]) => {
      const document = parsed[d];
      const quote = document?.lines.find((row) => row.page === page && row.line === line)?.text;
      if (!document || !quote) throw new Error(`${id}: invalid annotation span ${d}/${page}/${line}.`);
      return { filename: document.filename, page, line, start: 0, end: quote.length, quote };
    });
    return validateBenchmarkLabels({ version: 1, packetId: id, split: 'held_out', scenarioFamily: family, templateFamily: documents[0]!.template,
      sourceTemplateFamilies: documents.map(({ template }) => template), review: { status: 'provisional', origin: 'developer_reviewed_synthetic', annotators: [], decisions: [] },
      tasks: answer.tasks.map(({ refs, actionRefs, ...entry }) => ({ ...entry, evidence: link(refs), ...(actionRefs ? { actionEvidence: link(actionRefs) } : {}) })),
      findings: answer.findings.map(({ refs, ...entry }) => ({ ...entry, evidence: link(refs), searchedScope: entry.type === 'missing_detail' ? 'All documents in this fictional packet.' : null })),
      excluded: answer.excluded.map(({ refs, ...entry }) => ({ ...entry, evidence: link(refs) })), }, parsed);
  });
  assertGroupDisjoint(labels);
  const config = await json(freeze);
  assert.deepEqual(await implementationDigests(Object.keys(config.implementation)), config.implementation);
  await writeJson(path('labels.json'), labels);
  await writeJson(path('seal.json'), { inputs: await fileDigests(directory, ['design.json', 'sources.json', 'source-reference.json', 'overlap.json', 'annotations.json', 'labels.json', 'provenance.md']),
    implementation: config.implementation, referenceHash: hashJson(sources), sealedBeforeInference: true });
}

if (import.meta.main) {
  if (process.argv[2] === 'sources') await build();
  else if (process.argv[2] === 'seal') await seal();
  else throw new Error('Use sources or seal.');
}
