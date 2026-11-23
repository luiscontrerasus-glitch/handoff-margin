import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { assertGroupDisjoint, packetLabels, validateBenchmarkLabels } from '../src/benchmark.ts';
import { sourceDocumentSchema } from '../src/contracts.ts';
import type { SourceDocument } from '../src/contracts.ts';
import { evaluationArchive } from '../src/evaluation.ts';
import { cohort, fileDigests, hashJson, json, manifestSchema, readPackets, repo, sha, verifySourceMetadata, writeJson } from './held-out-inputs.ts';

const metadataProof = new URL('metadata-check.json', cohort);
const documentsRoot = new URL('documents/', cohort);
const manifestPath = new URL('manifest.json', cohort);
const independentProof = new URL('source-overlap.json', cohort);
const sourceRefs = new URL('source-reference.json', cohort);

// Pages contain authored rows with optional coordinates, point sizes and bold face.
const layoutRow = z.union([z.string(), z.tuple([z.string(), z.number(), z.number(), z.number(), z.boolean()])]);
const layouts = z.array(z.strictObject({ id: z.string(), scenarioFamily: z.string(), documents: z.array(z.strictObject({
  filename: z.string(), templateFamily: z.string(), text: z.string().optional(), crlf: z.boolean().optional(),
  pages: z.array(z.array(layoutRow).min(1)).min(1).max(12).optional(),
})).min(1).max(2) })).length(30);

function pdf(pages: z.infer<typeof layoutRow>[][]) {
  const escape = (text: string) => text.replaceAll(/([\\()])/g, '\\$1');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${5 + index * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
  for (const [pageIndex, rows] of pages.entries()) {
    const pageId = 5 + pageIndex * 2;
    const content = rows.map((row, index) => {
      const [text, x, y, size, bold] = typeof row === 'string' ? [row, 54, 735 - 21 * index, 11, false] as const : row;
      if (/[^ -~]/.test(text)) throw new Error('PDF row must use printable ASCII.');
      return `BT /F${bold ? 2 : 1} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escape(text)}) Tj ET`;
    }).join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
      `<< /Length ${content.length + 1} >>\nstream\n${content}\nendstream`);
  }
  let output = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(output.length).padStart(10, '0')} 00000 n \n`);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = output.length;
  output += `xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, 'ascii');
}

async function buildSourceBytes(path: string) {
  const source = layouts.parse(JSON.parse(await readFile(path, 'utf8')));
  const prepared = source.map(({ id, scenarioFamily, documents }) => ({ id, scenarioFamily, documents: documents.map((document) => {
    if (document.filename.endsWith('.pdf') ? !document.pages || document.text !== undefined : document.text === undefined || document.pages) throw new Error(`Invalid author layout: ${id}.`);
    const buffer = document.pages ? pdf(document.pages) : Buffer.from(document.crlf ? document.text!.replaceAll('\n', '\r\n') : document.text!, 'utf8');
    return { buffer, filename: document.filename, templateFamily: document.templateFamily, sha256: sha(buffer), bytes: buffer.length };
  }) }));
  const manifest = manifestSchema.parse({ version: 1, provenance: 'original-fictitious-coder-authored', packets: prepared.map(({ documents, ...packet }) => ({ ...packet,
    documents: documents.map(({ buffer: _buffer, ...document }) => document),
  })) });
  await mkdir(documentsRoot);
  for (const { id, documents } of prepared) {
    const directory = new URL(`${id}/`, documentsRoot);
    await mkdir(directory);
    await Promise.all(documents.map(({ filename, buffer }) => writeFile(new URL(filename, directory), buffer, { flag: 'wx' })));
  }
  await writeJson(manifestPath, manifest);
}

const normalized = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
function shingles(words: string[]) {
  return new Set(words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`));
}
const packetText = (documents: SourceDocument[]) => documents.flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n');
function compare(id: string, text: string, previous: Array<{ id: string; text: string }>) {
  const words = normalized(text);
  const terms = shingles(words);
  if (!words.length) throw new Error(`${id}: no text for the overlap check.`);
  const comparisons = previous.map((item) => {
    const other = normalized(item.text);
    const sequences = shingles(other);
    const shared = [...terms].filter((term) => sequences.has(term)).length;
    return { id: item.id, jaccard: shared / (terms.size + sequences.size - shared || 1), exact: sha(words.join(' ')) === sha(other.join(' ')) };
  });
  if (comparisons.some(({ exact }) => exact)) throw new Error(`${id}: normalized text matches a development source.`);
  return { id, normalizedSha256: sha(words.join(' ')), nearest: comparisons.toSorted((a, b) => b.jaccard - a.jaccard).slice(0, 3), flagged: comparisons.filter(({ jaccard }) => jaccard >= 0.5).map((item) => item.id) };
}

async function checkOverlap() {
  const manifest = manifestSchema.parse(await json(manifestPath));
  const checks = await verifySourceMetadata(manifest);
  const baseline = evaluationArchive.parse(await json(new URL('benchmark/results/m4-development/predictions.json', repo))).packets;
  const actual = await readPackets(manifest);
  const documents = actual.flatMap((packet) => packet.documents.map((document) => compare(`${packet.id}/${document.filename}`, packetText([document]),
    baseline.flatMap((dev) => dev.documents.map((doc) => ({ id: `${dev.id}/${doc.filename}`, text: packetText([doc]) }))))));
  const packets = actual.map(({ id, documents: docs }) => compare(id, packetText(docs), baseline.map((dev) => ({ id: dev.id, text: packetText(dev.documents) }))));
  await writeJson(independentProof, { ...checks, normalization: 'NFKC, lowercase, Unicode letter and digit tokens', wordShingleSize: 3, reviewAt: 0.5, documents, packets });
  await writeJson(sourceRefs, actual.map(({ id, documents: docs, parserError }) => ({ id, documents: docs, parserError })));
}

const ref = z.tuple([z.number().int().nonnegative(), z.number().int().positive(), z.number().int().positive()]);
const annotationTask = packetLabels.shape.tasks.element.omit({ evidence: true, actionEvidence: true }).extend({ refs: z.array(ref).min(1), actionRefs: z.array(ref).optional() });
const annotationFinding = packetLabels.shape.findings.element.omit({ evidence: true, searchedScope: true }).extend({ refs: z.array(ref).min(1) });
const annotation = z.array(z.strictObject({ id: z.string(), rationale: z.string().min(1), tasks: z.array(annotationTask), findings: z.array(annotationFinding),
  excluded: z.array(z.strictObject({ id: z.string(), reason: z.string(), refs: z.array(ref).min(1) })).optional(),
})).length(30);

async function sealLabels() {
  const manifest = manifestSchema.parse(await json(manifestPath));
  await verifySourceMetadata(manifest);
  await readFile(metadataProof);
  await readFile(independentProof);
  const references = z.array(z.object({ id: z.string(), documents: z.array(sourceDocumentSchema) })).parse(await json(sourceRefs));
  const sourceLabels = annotation.parse(await json(new URL('annotations.json', cohort)));
  const byId = new Map(sourceLabels.map((packet) => [packet.id, packet]));
  if (byId.size !== manifest.packets.length) throw new Error('Labels must cover each packet exactly once.');
  const labels = manifest.packets.map((packet) => {
    const expected = byId.get(packet.id);
    const docs = references.find(({ id }) => id === packet.id)?.documents;
    if (!expected || !docs) throw new Error(`${packet.id}: missing annotation or source transcription.`);
    const spans = (refs: z.infer<typeof ref>[]) => refs.map(([documentIndex, page, line]) => {
      const document = docs[documentIndex];
      const source = document?.lines.find((item) => item.page === page && item.line === line);
      if (!source?.text || !document) throw new Error(`${packet.id}: missing annotated source ${documentIndex}/${page}/${line}.`);
      return { filename: document.filename, page, line, start: 0, end: source.text.length, quote: source.text };
    });
    return validateBenchmarkLabels({ version: 1, packetId: packet.id, split: 'held_out', scenarioFamily: packet.scenarioFamily,
      templateFamily: packet.documents[0]!.templateFamily, sourceTemplateFamilies: [...new Set(packet.documents.map(({ templateFamily }) => templateFamily))],
      review: { status: 'provisional', origin: 'developer_reviewed_synthetic', annotators: [], decisions: [] },
      tasks: expected.tasks.map(({ refs, actionRefs, ...task }) => ({ ...task, evidence: spans(refs), ...(actionRefs ? { actionEvidence: spans(actionRefs) } : {}) })),
      findings: expected.findings.map(({ refs, ...finding }) => ({ ...finding, searchedScope: finding.type === 'missing_detail' ? 'All current and historical source documents in this packet.' : null, evidence: spans(refs) })),
      excluded: expected.excluded?.map(({ refs, ...item }) => ({ ...item, evidence: spans(refs) })),
    }, docs);
  });
  const dev = z.array(packetLabels).parse(await json(new URL('benchmark/results/m4-development/labels.json', repo)));
  assertGroupDisjoint([...dev, ...labels]);
  await writeJson(new URL('labels.json', cohort), labels);
  const files = ['manifest.json', 'metadata-check.json', 'source-overlap.json', 'source-reference.json', 'annotations.json', 'labels.json', 'provenance.md'];
  await writeJson(new URL('seal.json', cohort), { version: 1, beforeInference: true, metadata: await fileDigests(cohort, files),
    parsedSources: hashJson(references.map(({ id, documents }) => ({ id, documents }))), frozenConfiguration: await fileDigests(repo, ['benchmark/freeze/m5-v1.json']),
    sourceDigestsIn: 'manifest.json', preregistration: 'c484407f3d0197d08e0d1e8516301b443bfd6969' });
}

if (import.meta.main) {
  const stage = process.argv[2];
  if (stage === 'build' && process.argv[3]) await buildSourceBytes(process.argv[3]);
  else if (stage === 'metadata') await writeJson(metadataProof, await verifySourceMetadata(manifestSchema.parse(await json(manifestPath))));
  else if (stage === 'overlap') { await readFile(metadataProof); await checkOverlap(); }
  else if (stage === 'seal') await sealLabels();
  else throw new Error('Use build <source-layout-file>, metadata, overlap, or seal.');
}
