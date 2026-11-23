import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { bestMatching } from '../scripts/m5-loss-audit.ts';
import { parsePacket, resolveEvidence } from '../src/documents.ts';
import { evaluationArchive } from '../src/evaluation.ts';
import { evaluateResearchV2 } from '../src/research-v2/pipeline.ts';

const docs = (...texts: string[]) => parsePacket(texts.map((text, index) => ({ filename: `packet-${index}.txt`, bytes: Buffer.from(text) })));
const visit = 'Visit FK-120. Attend the Cedar Harbor appointment on January 7, 2027.';

test('v2 recovers all four M5 appointment times from exact adjacent source spans', async () => {
  const archive = evaluationArchive.parse(JSON.parse(await readFile(new URL('../benchmark/results/m5-held-out/predictions.json', import.meta.url), 'utf8')));
  for (const [packetId, times] of [['m5-01', ['09:20']], ['m5-08', ['10:40']], ['m5-16', ['10:30', '15:40']]] as const) {
    const { documents } = archive.packets.find(({ id }) => id === packetId)!;
    const report = evaluateResearchV2(documents);
    for (const expected of times) {
      const matched = report.tasks.find(({ kind, time }) => kind === 'attend' && time === expected);
      assert(matched, `${packetId} lost ${expected}`);
      assert.equal(matched.status, 'ready_for_review');
      const field = report.factProofs.find(({ taskId }) => taskId === matched.id)?.fields.find(({ key, value }) => key === 'time' && value === expected);
      assert(field?.evidence.length);
      assert(field.evidence.every((citation) => resolveEvidence(documents, citation)?.text.includes(expected)));
    }
  }
});

test('v2 holds unresolved explicit times and demonstrates the completeness ablation', async () => {
  for (const time of ['Time: to be confirmed.', 'Start time - 09:10 or 10:10.', 'Arrival time = late morning.']) {
    const documents = await docs(`${visit}\nLocation: West Entrance.\n${time}`);
    const guarded = evaluateResearchV2(documents);
    assert.equal(guarded.tasks[0]?.status, 'needs_clarification');
    assert(guarded.findings.some(({ category, evidence }) => category === 'time' && evidence.some(({ quote }) => quote === time)));
    assert.equal(evaluateResearchV2(documents, { enforceCompleteness: false }).tasks[0]?.status, 'ready_for_review');
  }
});

test('v2 rejects unscoped timing rather than filling it from another document', async () => {
  const report = evaluateResearchV2(await docs(visit, 'ROUTE WINDOW\nTime: 17:35.'));
  assert.equal(report.tasks[0]?.status, 'needs_clarification');
  assert.equal(report.tasks[0]?.time, null);
  assert(report.findings.some(({ category }) => category === 'time'));
});

test('v2 uses scoped replacement and withdrawal, preserving an independently timed later visit', async () => {
  const documents = await docs(`${visit}\nLocation: West Entrance.\nTime: 09:00.\nVisit FK-120. Attend the Cedar Harbor appointment on January 9, 2027.\nLocation: West Entrance.\nTime: 11:30.`,
    'Visit FK-120. The January 7 booking has been withdrawn.\nVisit FK-120. Revised: Location: side lobby.');
  const report = evaluateResearchV2(documents);
  assert.equal(report.tasks.find(({ date }) => date === '2027-01-07')?.status, 'cancelled');
  assert.equal(report.tasks.find(({ date, location }) => date === '2027-01-09' && location === 'West Entrance')?.status, 'superseded');
  const replacement = report.tasks.find(({ location }) => location === 'side lobby')!;
  assert.equal(replacement.status, 'ready_for_review');
  assert.equal(replacement.time, '11:30');
  assert(replacement.evidence.some(({ quote }) => quote.includes('Revised:')));
});

test('v2 holds conditions outside the action line and linked conditional prohibitions', async () => {
  const report = evaluateResearchV2(await docs('If the return window reopens:\n    Submit the access certificate to the Annex Counter.\nBring the red voucher.',
    'Do not bring the red voucher unless the transfer memo has arrived.'));
  assert.equal(report.tasks.length, 2);
  assert(report.tasks.every(({ status }) => status === 'needs_clarification'));
  assert(report.findings.every(({ category }) => category === 'condition'));
});

test('v2 verifies additional exact model-backed wording and rejects a valid quote with a fabricated action', async () => {
  const text = 'Get a hard copy of the transport certificate.\nPrint the claim docket.';
  const documents = await docs(text);
  const raw = JSON.stringify({ tasks: [
    { line: 1, kind: 'print', target: 'transport certificate', quote: text.split('\n')[0], date: null, phone: null },
    { line: 2, kind: 'bring', target: 'claim docket', quote: 'Print the claim docket.', date: null, phone: null },
  ] });
  assert.equal(evaluateResearchV2(documents).tasks.length, 1);
  const hybrid = evaluateResearchV2(documents, { qwenRaw: raw });
  assert.equal(hybrid.tasks.filter(({ kind }) => kind === 'print').length, 2);
  assert.equal(hybrid.tasks.some(({ kind }) => kind === 'bring'), false);
  assert(hybrid.decisions.some(({ evidenceValidity }) => evidenceValidity === 'unsupported_action'));
});

test('v2 holds a source-backed task if an exact model proposal supplies an unsupported date', async () => {
  const documents = await docs(visit);
  const raw = JSON.stringify({ tasks: [{ line: 1, kind: 'attend', target: 'Cedar Harbor appointment', quote: visit, date: '2027-02-21', phone: null }] });
  const result = evaluateResearchV2(documents, { qwenRaw: raw });
  assert.equal(result.tasks[0]?.date, '2027-01-07');
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert(result.decisions.some(({ evidenceValidity }) => evidenceValidity === 'unsupported_field'));
});

test('maximum-weight matching favors source-supported pairs and counts each proposal once', () => {
  const matched = bestMatching([[14, 11], [13, 10]], 2);
  assert.equal(matched.size, 2);
  const optimal = bestMatching([[14, 13], [12, 1]], 2);
  assert.deepEqual([...optimal], [[0, 1], [1, 0]]);
  assert.equal(bestMatching([[1, 1, 1]], 3).size, 1);
  assert.equal(bestMatching([[0, 0]], 2).size, 0);
});
