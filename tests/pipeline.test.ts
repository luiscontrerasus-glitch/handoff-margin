import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { assertGroupDisjoint, validateBenchmarkLabels } from '../src/benchmark.ts';
import type { Candidate, Extractor } from '../src/contracts.ts';
import { citeLine, parsePacket, resolveEvidence } from '../src/documents.ts';
import { calendarDate } from '../src/logistics.ts';
import { createLocalModel } from '../src/model.ts';
import { extractPacket, verifyCandidates } from '../src/pipeline.ts';
import { loadSmokePackets, renderSyntheticPdf } from '../scripts/synthetic-packets.ts';

const modelPromise = createLocalModel();
const packetsPromise = loadSmokePackets();
const textInput = (text: string) => ({ filename: 'synthetic.txt', bytes: Buffer.from(text) });

test('uses real local inference on a two-document PDF and text packet', async () => {
  const [packet] = await packetsPromise;
  const result = await extractPacket(packet!.documents, await modelPromise);
  assert.deepEqual(result.documents.map(({ format }) => format), ['pdf', 'text']);
  assert.equal(result.tasks.filter(({ status }) => status === 'ready_for_review').length, 1);
  assert.equal(result.tasks.filter(({ status }) => status === 'needs_clarification').length, 2);
  const [finding] = result.findings;
  assert.equal(finding?.type, 'contradiction');
  assert.equal(finding?.evidence.length, 2);
  for (const citation of finding!.evidence) assert(resolveEvidence(result.documents, citation));
});

test('reports missing equipment contact and merges identical instructions across sources', async () => {
  const [, packet] = await packetsPromise;
  const result = await extractPacket(packet!.documents, await modelPromise);
  const paperwork = result.tasks.filter(({ kind }) => kind === 'bring');
  assert.equal(paperwork.length, 1);
  assert.equal(paperwork[0]?.evidence.length, 2);
  const contact = result.tasks.find(({ kind }) => kind === 'call_equipment');
  assert.equal(contact?.status, 'needs_clarification');
  assert.equal(contact?.phone, null);
  assert.equal(result.findings[0]?.type, 'missing_detail');
});

test('blocks missing and relative attendance dates and rejects historical instructions', async () => {
  const [, , packet] = await packetsPromise;
  const result = await extractPacket(packet!.documents, await modelPromise);
  assert.deepEqual(result.findings.map(({ type }) => type), ['missing_detail', 'ambiguity', 'unsupported_action']);
  assert.equal(result.tasks.length, 2);
  assert(result.tasks.every(({ status }) => status === 'needs_clarification'));
});

test('rejects an exact quote that does not support the proposed action or clinical scope', async () => {
  const documents = await parsePacket([textInput('Print the registration form.\nPrint the medication instructions.')]);
  const document = documents[0]!;
  const [first, second] = document.lines;
  const candidates: Candidate[] = [
    { kind: 'bring', evidence: citeLine(document, first!), date: null, phone: null },
    { kind: 'print', evidence: citeLine(document, second!), date: null, phone: null },
  ];
  const audit = verifyCandidates(documents, candidates);
  assert.equal(audit.tasks.length, 0);
  assert.deepEqual(audit.findings.map(({ type }) => type), ['unsupported_action', 'unsupported_action']);
});

test('rejects false date and phone claims attached to valid source citations', async () => {
  const documents = await parsePacket([textInput('Attend your Grove Clinic appointment on 2026-12-01.\nCall the equipment desk at 202-555-0120 to arrange pickup.')]);
  const document = documents[0]!;
  const [first, second] = document.lines;
  const candidates: Candidate[] = [
    { kind: 'attend', evidence: citeLine(document, first!), date: '2026-12-04', phone: null },
    { kind: 'call_equipment', evidence: citeLine(document, second!), date: null, phone: '202-555-0121' },
  ];
  const audit = verifyCandidates(documents, candidates);
  assert.equal(audit.tasks.length, 0);
  assert.deepEqual(audit.findings.map(({ type }) => type), ['unsupported_field', 'unsupported_field']);
});

test('rejects wrong page and stale digest and restores a condition omitted by a partial quote', async () => {
  const full = 'Bring the visitor form if requested.';
  const documents = await parsePacket([textInput(full)]);
  const document = documents[0]!;
  const evidence = citeLine(document, document.lines[0]!);
  const partial = 'Bring the visitor form';
  const badCitations = [
    { ...evidence, page: 2 },
    { ...evidence, digest: '0'.repeat(64) },
    { ...evidence, end: partial.length, quote: partial },
  ];
  const audit = verifyCandidates(documents, badCitations.map((citation) => ({ kind: 'bring', evidence: citation, date: null, phone: null })));
  assert.equal(audit.tasks[0]?.status, 'needs_clarification');
  assert.deepEqual(audit.findings.map(({ type }) => type), ['invalid_evidence', 'invalid_evidence', 'ambiguity']);
});

test('keeps separate appointment identifiers separate and rejects impossible dates', async () => {
  const result = await extractPacket([textInput('Visit A-11. Attend the Grove Clinic follow-up on December 1, 2026.\nVisit A-12. Attend the Grove Clinic follow-up on December 2, 2026.')], await modelPromise);
  assert.equal(result.tasks.length, 2);
  assert.equal(result.findings.length, 0);
  assert.equal(calendarDate('February 30, 2026'), null);
  assert.equal(calendarDate('2026-02-30'), null);
  assert.equal(calendarDate('February 28, 2026'), '2026-02-28');
});

test('rejects malformed uploads, invalid UTF-8, and PDF pages without a text layer', async () => {
  await assert.rejects(parsePacket([{ filename: 'wrong.pdf', bytes: Buffer.from('plain text') }]), /match its extension/);
  await assert.rejects(parsePacket([{ filename: 'broken.txt', bytes: Uint8Array.of(255) }]), /UTF-8/i);
  await assert.rejects(parsePacket([{ filename: 'blank.pdf', bytes: renderSyntheticPdf(['']) }]), /no readable text layer/);
});

test('rejects model output that falls outside the Zod contract', async () => {
  const invalid: Extractor = { name: 'invalid', async predict() { return [{ kind: 'change_medication' }]; } };
  await assert.rejects(extractPacket([textInput('Print the visitor form.')], invalid), { name: 'ZodError' });
});

test('propagates model failures and aborts timed-out extraction', async () => {
  const failed: Extractor = { name: 'failed', async predict() { throw new Error('Model unavailable'); } };
  await assert.rejects(extractPacket([textInput('Print the visitor form.')], failed), /Model unavailable/);
  let aborted = false;
  const slow: Extractor = { name: 'slow', async predict(_documents, signal) {
    return new Promise((resolve) => signal.addEventListener('abort', () => { aborted = true; resolve([]); }, { once: true }));
  } };
  await assert.rejects(extractPacket([textInput('Print the visitor form.')], slow, 20), /timed out/);
  assert.equal(aborted, true);
});

test('validates label spans and rejects split leakage and unsupported review claims', async () => {
  const [packet] = await packetsPromise;
  const documents = await parsePacket(packet!.documents);
  const json = JSON.parse(await readFile(new URL('../benchmark/labels/smoke-appointments.json', import.meta.url), 'utf8'));
  const labels = validateBenchmarkLabels(json, documents);
  assert.equal(labels.tasks.length, 3);
  assert.throws(() => validateBenchmarkLabels({ ...json, review: { status: 'independently_checked', annotators: ['a'], decisions: [] } }, documents), /two named reviewer aliases/);
  assert.throws(() => assertGroupDisjoint([labels, { ...labels, packetId: 'another', split: 'held_out' }]), /crosses benchmark splits/);
});
