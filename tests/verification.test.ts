import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendClarificationReview, recordClarification } from '../src/clarifications.ts';
import type { Candidate, TaskKind } from '../src/contracts.ts';
import { citeLine, parsePacket } from '../src/documents.ts';
import { surfaceFields } from '../src/logistics.ts';
import { verifyCandidates } from '../src/pipeline.ts';

type Proposal = [document: number, line: number, kind: TaskKind, changes?: Partial<Candidate>];

async function verify(texts: string[], proposals: Proposal[]) {
  const documents = await parsePacket(texts.map((text, index) => ({ filename: `synthetic-${index}.txt`, bytes: Buffer.from(text) })));
  const candidates = proposals.map(([source, row, kind, changes]): Candidate => {
    const document = documents[source]!;
    const line = document.lines[row - 1]!;
    return { kind, ...surfaceFields(line.text), evidence: citeLine(document, line), ...changes };
  });
  return { documents, candidates, ...verifyCandidates(documents, candidates) };
}

test('A: explicit cancellation blocks a proposed visit even when the model misses the notice', async () => {
  const result = await verify([
    'Visit A-1. Attend the North Clinic appointment on December 2, 2026.',
    'Issued: December 1, 2026\nVisit A-1 was cancelled.',
  ], [[0, 1, 'attend']]);
  assert.equal(result.tasks[0]?.status, 'cancelled');
  assert.equal(result.findings[0]?.category, 'cancellation');
  assert.deepEqual(result.decisions[0]?.conflictingEvidence.map(({ documentId }) => documentId), ['document-1', 'document-2']);
});

test('B: an unproposed contradictory date still blocks the matching visit', async () => {
  const result = await verify([
    'Visit B-2. Attend the Harbor Clinic follow-up on December 2, 2026.',
    'Visit B-2. Go to the Harbor Clinic follow-up on December 4, 2026.',
  ], [[0, 1, 'attend']]);
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.equal(result.findings[0]?.type, 'contradiction');
  assert.equal(result.findings[0]?.category, 'date');
  assert.match(result.findings[0]!.evidence[1]!.quote, /December 4/);
});

test('C: same-page date split across adjacent labeled lines stays eligible', async () => {
  const result = await verify([
    'Visit C-3. Attend your Lake Clinic appointment.\nDate: December 3,\n2026\nLocation: Building B',
  ], [[0, 1, 'attend']]);
  const task = result.tasks[0];
  assert.equal(task?.status, 'ready_for_review');
  assert.equal(task?.date, 'December 3, 2026');
  assert.equal(task?.location, 'Building B');
  assert.deepEqual(task?.evidence.map(({ line }) => line), [1, 2, 3, 4]);
});

test('D: a valid action with only-if or unless remains blocked with its original prerequisite', async () => {
  const result = await verify([
    'Only if the office confirms pickup, bring the loan form.\nCollect the walker unless the equipment desk cancels pickup.',
  ], [[0, 1, 'bring'], [0, 2, 'pick_up']]);
  assert.deepEqual(result.tasks.map(({ status }) => status), ['needs_clarification', 'needs_clarification']);
  assert.deepEqual(result.decisions.map(({ conditions }) => conditions), [
    ['Only if the office confirms pickup'], ['unless the equipment desk cancels pickup.'],
  ]);
  assert(result.decisions.every(({ evidenceValidity, reasonCodes }) => evidenceValidity === 'supported' && reasonCodes.includes('unresolved_condition')));
});

test('E: perfect confidence and real citation cannot authorize a different action', async () => {
  const result = await verify(['Print the signed intake form.'], [[0, 1, 'submit', { confidence: 1 }]]);
  assert.equal(result.tasks.length, 0);
  assert.equal(result.decisions[0]?.extractionConfidence, 1);
  assert.equal(result.decisions[0]?.evidenceValidity, 'unsupported_action');
  assert.equal(result.decisions[0]?.status, 'rejected');
});

test('F: a number for the wrong department cannot satisfy a reference', async () => {
  const result = await verify([
    'Call the equipment desk using the number in the contact box to arrange delivery.',
    'Contact box:\nBilling office phone: 202-555-0180',
  ], [[0, 1, 'call_equipment'], [0, 1, 'call_equipment', { phone: '202-555-0180' }]]);
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.equal(result.tasks[0]?.phone, null);
  assert.deepEqual(result.decisions[0]?.missingInformation, ['phone']);
  assert.equal(result.decisions[1]?.evidenceValidity, 'unsupported_field');
});

test('G: duplicates with different wording retain both sources while distinct destinations survive', async () => {
  const result = await verify([
    'Print a copy of the visit summary for your records.\nBring the visit summary to Office A.',
    'Print out the visit summary.\nBring the visit summary to Office B.',
  ], [[0, 1, 'print'], [1, 1, 'print'], [0, 2, 'bring'], [1, 2, 'bring']]);
  const printed = result.tasks.filter(({ kind }) => kind === 'print');
  assert.equal(printed.length, 1);
  assert.equal(printed[0]?.evidence.length, 2);
  assert.equal(result.tasks.filter(({ kind }) => kind === 'bring').length, 2);
  assert.equal(result.decisions[0]?.taskId, result.decisions[1]?.taskId);
});

test('H: explicit replacement for the same visit retires the old date without inventing a task', async () => {
  const texts = [
    'Visit H-8. Attend the Lake Clinic appointment on December 2, 2026.',
    'Correction for visit H-8: December 5, 2026 replaces December 2, 2026.\nVisit H-8. Attend the Lake Clinic appointment on December 5, 2026.',
  ];
  const result = await verify(texts, [[0, 1, 'attend'], [1, 2, 'attend']]);
  assert.deepEqual(result.tasks.map(({ status }) => status), ['superseded', 'ready_for_review']);
  assert(result.decisions.every(({ supersessionEvidence }) => supersessionEvidence.some(({ quote }) => quote.includes('replaces'))));
  const olderOnly = await verify(texts, [[0, 1, 'attend']]);
  assert.deepEqual(olderOnly.tasks.map(({ status }) => status), ['superseded']);
});

test('I: the later issue date establishes no document authority', async () => {
  const result = await verify([
    'Issued: November 20, 2026\nVisit I-9. Attend the Bay Clinic appointment on December 2, 2026.',
    'Issued: November 23, 2026\nVisit I-9. Attend the Bay Clinic appointment on December 4, 2026.',
  ], [[0, 2, 'attend'], [1, 2, 'attend']]);
  assert(result.tasks.every(({ status }) => status === 'needs_clarification'));
  assert(result.decisions.every(({ supersessionEvidence }) => supersessionEvidence.length === 0));
});

test('J: an unrelated date is not attached to an undated visit', async () => {
  const result = await verify([
    'Visit J-10. Attend the Shore Clinic follow-up.\nVisit J-11 date: December 7, 2026',
  ], [[0, 1, 'attend']]);
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.deepEqual(result.decisions[0]?.missingInformation, ['date']);
});

test('K: incompatible locations in the same document are linked and withheld', async () => {
  const result = await verify([
    'Visit K-11. Attend your Harbor Clinic appointment on December 3, 2026 at Room A.\nVisit K-11. Attend your Harbor Clinic appointment on December 3, 2026 at Room B.',
  ], [[0, 1, 'attend'], [0, 2, 'attend']]);
  assert(result.tasks.every(({ status }) => status === 'needs_clarification'));
  assert(result.findings.some(({ type, category }) => type === 'contradiction' && category === 'location'));
});

test('L: a legitimate action span is sufficient when the verifier checks the rest of the source', async () => {
  const text = 'Print the intake form for your records.';
  const { candidates, documents } = await verify([text], [[0, 1, 'print']]);
  const span = 'Print the intake form';
  const first = candidates[0]!;
  const result = verifyCandidates(documents, [{ ...first, evidence: { ...first.evidence, end: span.length, quote: span } }]);
  assert.equal(result.tasks[0]?.status, 'ready_for_review');
  assert.equal(result.tasks[0]?.evidence[0]?.quote, text);
});

test('an exact visit identifier and exact department name can link facts across documents', async () => {
  const result = await verify([
    'Visit P-4. Attend the Vista Clinic follow-up.\nCall the equipment desk using the number in the contact box to arrange pickup.',
    'Visit P-4 date: December 8, 2026\nEquipment desk phone: (202) 555-0144',
  ], [[0, 1, 'attend'], [0, 2, 'call_equipment']]);
  assert.deepEqual(result.tasks.map(({ status }) => status), ['ready_for_review', 'ready_for_review']);
  assert.equal(result.tasks[0]?.date, 'December 8, 2026');
  assert.equal(result.tasks[1]?.phone, '(202) 555-0144');
  assert(result.tasks.every(({ evidence }) => evidence.some(({ documentId }) => documentId === 'document-2')));
});

test('intervening instructions prevent an unscoped labeled date from jumping to an earlier task', async () => {
  const result = await verify([
    'Attend the Lake Clinic appointment.\nPrint the intake form.\nDate: December 8, 2026',
  ], [[0, 1, 'attend']]);
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.equal(result.tasks[0]?.date, null);
});

test('competing corrections and correction-cancellation combinations stay unresolved', async () => {
  const appointment = 'Visit Y-1. Attend your Lake Clinic appointment on December 2, 2026.';
  const correction = 'Correction for visit Y-1: December 3, 2026 replaces December 2, 2026.';
  for (const disputed of ['Correction for visit Y-1: December 4, 2026 replaces December 2, 2026.', 'Visit Y-1 was cancelled.']) {
    const result = await verify([appointment, `${correction}\n${disputed}`], [[0, 1, 'attend']]);
    assert.equal(result.tasks[0]?.status, 'needs_clarification');
    assert(result.decisions[0]?.reasonCodes.includes('uncertain_precedence'));
  }
});

test('an explicit do-not instruction stops a paperwork task and a conditional prohibition stays unresolved', async () => {
  const exact = await verify(['Bring the consent form.\nDo not bring the consent form.'], [[0, 1, 'bring']]);
  assert.equal(exact.tasks[0]?.status, 'cancelled');
  const conditional = await verify(['Bring the consent form.\nDo not bring the consent form unless the clinic requests it.'], [[0, 1, 'bring']]);
  assert.equal(conditional.tasks[0]?.status, 'needs_clarification');
});

test('provenance reports and reviewer append operations cannot change task eligibility', async () => {
  const result = await verify(['Attend the Harbor Clinic appointment.'], [[0, 1, 'attend']]);
  const decision = result.decisions[0]!;
  const report = recordClarification(decision, {
    recordedBy: 'Synthetic coordinator', attributedTo: 'Synthetic care team', channel: 'phone',
    receivedAt: '2026-11-23T12:00:00-05:00', statement: 'The fictional clerk stated the date.',
  });
  const reviewed = appendClarificationReview(report, {
    reviewedBy: 'Synthetic reviewer', reviewedAt: '2026-11-23T12:30:00-05:00', status: 'provenance_checked', note: 'Recorded reporter and channel.',
  });
  assert.equal(reviewed.taskId, decision.taskId);
  assert.deepEqual(reviewed.sourceDigests, [decision.supportingEvidence[0]!.digest]);
  assert.equal(report.reviews.length, 0);
  assert.equal(reviewed.reviews.length, 1);
  assert.equal(decision.status, 'needs_clarification');
  assert.throws(() => appendClarificationReview(reviewed, {
    reviewedBy: 'Someone', reviewedAt: '2026-11-23T12:31:00-05:00', status: 'approved', note: 'Invalid override.',
  }));
});

test('explicit colloquial cancellation also blocks a directly linked paperwork obligation', async () => {
  const result = await verify([
    'Visit A-9. Attend the Mora Clinic appointment on December 9, 2026.\nVisit A-9. Bring the transit form.',
    'Your appointment for visit A-9 is off.',
  ], [[0, 1, 'attend'], [0, 2, 'bring']]);
  assert.deepEqual(result.tasks.map(({ status }) => status), ['cancelled', 'cancelled']);
});

test('a wrapped action includes both evidence lines and an adjacent prerequisite', async () => {
  const result = await verify(['Bring the signed\ntransport form to Reception.\nPrerequisite: The desk has confirmed pickup.'], [[0, 1, 'bring']]);
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.deepEqual(result.tasks[0]?.evidence.map(({ line }) => line), [1, 2, 3]);
  assert.deepEqual(result.decisions[0]?.conditions, ['The desk has confirmed pickup.']);
});

test('valid times remain eligible while different times and location placeholders are flagged', async () => {
  const original = 'Visit T-1. Attend the Bay Clinic appointment on December 9, 2026 at 2 PM.';
  const ready = await verify([original], [[0, 1, 'attend']]);
  assert.equal(ready.tasks[0]?.status, 'ready_for_review');
  assert.equal(ready.tasks[0]?.time, '14:00');
  const conflict = await verify([`${original}\nVisit T-1. Attend the Bay Clinic appointment on December 9, 2026 at 15:30.`], [[0, 1, 'attend'], [0, 2, 'attend']]);
  assert(conflict.findings.some(({ category, type }) => category === 'time' && type === 'contradiction'));
  const placeholder = await verify(['Attend the Bay Clinic appointment on December 9, 2026.\nLocation: TBD'], [[0, 1, 'attend']]);
  assert.equal(placeholder.tasks[0]?.status, 'needs_clarification');
  assert.deepEqual(placeholder.decisions[0]?.missingInformation, ['location']);
});
