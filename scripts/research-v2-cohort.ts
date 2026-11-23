import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { assertGroupDisjoint, packetLabels, validateBenchmarkLabels } from '../src/benchmark.ts';
import { sourceDocumentSchema } from '../src/contracts.ts';
import type { SourceDocument } from '../src/contracts.ts';
import { parsePacket } from '../src/documents.ts';
import { evaluationArchive } from '../src/evaluation.ts';
import { fileDigests, hashJson, json, repo, sha, writeJson } from './held-out-inputs.ts';
import { renderSyntheticPdf } from './synthetic-packets.ts';

const cohort = new URL('benchmark/research-v2/new-cohort/', repo);
const path = (name: string) => new URL(name, cohort);
const data = (name: string) => json(path(name));
const past = ['m4-development', 'm5-held-out'].map((run) => new URL(`benchmark/results/${run}/`, repo));
const tag = z.string().regex(/^[a-z0-9-]+$/);
const authorFile = z.array(z.strictObject({ id: tag, scenarioFamily: tag, documents: z.array(z.strictObject({ filename: z.string().regex(/^[a-z0-9-]+\.(txt|pdf)$/), template: tag,
  lines: z.array(z.string()).min(1), crlf: z.boolean().optional() })).min(1).max(2) })).length(16);
const ref = z.tuple([z.number().int().nonnegative(), z.number().int().positive(), z.number().int().positive()]);
const task = packetLabels.shape.tasks.element.omit({ evidence: true, actionEvidence: true }).extend({ refs: ref.array().min(1), actionRefs: ref.array().optional() });
const finding = packetLabels.shape.findings.element.omit({ evidence: true, searchedScope: true }).extend({ refs: ref.array().min(1) });
const rubric = z.array(z.strictObject({ id: tag, rationale: z.string(), tasks: task.array(), findings: finding.array(),
  excluded: z.array(z.strictObject({ id: tag, reason: z.string(), refs: ref.array().min(1) })), })).length(16);

export async function implementationDigests(paths: string[]) {
  return Object.fromEntries(await Promise.all([...paths].sort().map(async (name) => {
    const content = (await readFile(new URL(name, repo), 'utf8')).replaceAll('\r\n', '\n');
    return [name, { sha256: sha(content), bytes: Buffer.byteLength(content) }];
  })));
}

const tokens = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const shingles = (words: string[]) => new Set(words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`));
const textOf = (documents: SourceDocument[]) => documents.flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n');
function mostSimilar(id: string, source: string, others: Array<{ id: string; text: string }>) {
  const words = tokens(source), terms = shingles(words);
  const nearest = others.map((other) => {
    const comparison = tokens(other.text);
    if (comparison.join(' ') === words.join(' ')) throw new Error(`${id} repeats normalized text from ${other.id}.`);
    const otherTerms = shingles(comparison);
    const common = [...terms].filter((term) => otherTerms.has(term)).length;
    return { id: other.id, jaccard: common / (terms.size + otherTerms.size - common || 1) };
  }).toSorted((a, b) => b.jaccard - a.jaccard).slice(0, 3);
  return { id, hash: sha(words.join(' ')), nearest, manualReview: nearest[0]!.jaccard >= 0.45 };
}

async function build() {
  await readFile(new URL('benchmark/research-v2/implementation-freeze.json', repo));
  const authored = authorFile.parse(await data('source-design.json'));
  const archives = (await Promise.all(past.map(async (directory) => evaluationArchive.parse(await json(new URL('predictions.json', directory)))))).flatMap(({ packets }) => packets);
  const previousLabels = (await Promise.all(past.map(async (directory) => z.array(packetLabels).parse(await json(new URL('labels.json', directory)))))).flat();
  const scenarios = new Set(previousLabels.map(({ scenarioFamily }) => scenarioFamily));
  const templates = new Set(previousLabels.flatMap(({ templateFamily, sourceTemplateFamilies }) => [templateFamily, ...(sourceTemplateFamilies ?? [])]));
  const ids = new Set(archives.map(({ id }) => id));
  const digests = new Set(archives.flatMap(({ documents }) => documents.map(({ digest }) => digest)));
  const bundle = authored.map(({ id, scenarioFamily, documents }) => {
    if (ids.has(id) || scenarios.has(scenarioFamily)) throw new Error(`${id}: scenario or packet collision.`);
    ids.add(id); scenarios.add(scenarioFamily);
    return { id, scenarioFamily, documents: documents.map(({ filename, template, lines, crlf }) => {
      if (templates.has(template)) throw new Error(`${id}: source template overlaps a prior packet.`);
      templates.add(template);
      const bytes = Buffer.from(filename.endsWith('.pdf') ? renderSyntheticPdf(lines) : Buffer.from(lines.join(crlf ? '\r\n' : '\n')));
      const digest = sha(bytes);
      if (digests.has(digest)) throw new Error(`${id}: exact source duplicate.`);
      digests.add(digest);
      return { filename, template, sha256: digest, base64: bytes.toString('base64') };
    }) };
  });
  await writeJson(path('sources.json'), bundle);
  const packetTexts = archives.map(({ id, documents }) => ({ id, text: textOf(documents) }));
  const documentTexts = archives.flatMap(({ id, documents }) => documents.map((document) => ({ id: `${id}/${document.filename}`, text: textOf([document]) })));
  const references = [], packets = [], documents = [];
  for (const input of bundle) {
    const parsed = await parsePacket(input.documents.map(({ filename, base64 }) => ({ filename, bytes: Buffer.from(base64, 'base64') })));
    references.push({ id: input.id, documents: parsed });
    packets.push(mostSimilar(input.id, textOf(parsed), packetTexts));
    documents.push(...parsed.map((document) => mostSimilar(`${input.id}/${document.filename}`, textOf([document]), documentTexts)));
  }
  await writeJson(path('overlap.json'), { checked: ['M4 development', 'exposed M5'], metadataCollisions: 0, exactByteCollisions: 0, score: 'three-token Jaccard', manualThreshold: 0.45, packets, documents });
  await writeJson(path('source-reference.json'), references);
}

async function seal() {
  const author = authorFile.parse(await data('source-design.json'));
  const reference = z.array(z.object({ id: tag, documents: sourceDocumentSchema.array() })).length(16).parse(await data('source-reference.json'));
  const answers = rubric.parse(await data('annotations.json'));
  const labels = author.map(({ id, scenarioFamily, documents }) => {
    const answer = answers.find((item) => item.id === id);
    const parsed = reference.find((item) => item.id === id)?.documents;
    if (!answer || !parsed) throw new Error(`${id}: missing audited answers or source.`);
    const link = (refs: z.infer<typeof ref>[]) => refs.map(([index, page, line]) => {
      const document = parsed[index];
      const quote = document?.lines.find((row) => row.page === page && row.line === line)?.text;
      if (!document || !quote) throw new Error(`${id}: invalid gold anchor ${index}/${page}/${line}.`);
      return { filename: document.filename, page, line, start: 0, end: quote.length, quote };
    });
    return validateBenchmarkLabels({ version: 1, packetId: id, split: 'held_out', scenarioFamily, templateFamily: documents[0]!.template, sourceTemplateFamilies: documents.map(({ template }) => template),
      review: { status: 'provisional', origin: 'developer_reviewed_synthetic', annotators: [], decisions: [] },
      tasks: answer.tasks.map(({ refs, actionRefs, ...entry }) => ({ ...entry, evidence: link(refs), ...(actionRefs ? { actionEvidence: link(actionRefs) } : {}) })),
      findings: answer.findings.map(({ refs, ...entry }) => ({ ...entry, evidence: link(refs), searchedScope: entry.type === 'missing_detail' ? 'All sources in this synthetic packet.' : null })),
      excluded: answer.excluded.map(({ refs, ...entry }) => ({ ...entry, evidence: link(refs) })), }, parsed);
  });
  assertGroupDisjoint(labels);
  const expected = new Set(author.map(({ id }) => id));
  assert.deepEqual(new Set(answers.map(({ id }) => id)), expected);
  await writeJson(path('labels.json'), labels);
  const freeze = await json(new URL('benchmark/research-v2/implementation-freeze.json', repo));
  assert.deepEqual(await implementationDigests(Object.keys(freeze.implementation)), freeze.implementation);
  await writeJson(path('seal.json'), { inputs: await fileDigests(cohort, ['source-design.json', 'sources.json', 'source-reference.json', 'overlap.json', 'annotations.json', 'labels.json', 'provenance.md']),
    implementation: freeze.implementation, referenceHash: hashJson(reference), sealedBeforeInference: true });
}

if (import.meta.main) {
  if (process.argv[2] === 'sources') await build();
  else if (process.argv[2] === 'seal') await seal();
  else throw new Error('Use sources or seal.');
}
