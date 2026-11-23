import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePacket, resolveEvidence } from '../src/documents.ts';
import { evaluateResearchV3 } from '../src/research-v3/pipeline.ts';

const packet = (first: string, second?: string) => parsePacket([first, ...(second === undefined ? [] : [second])]
  .map((content, index) => ({ filename: `novel-source-${index}.txt`, bytes: Buffer.from(content) })));
const slotA = 'Visit NP-20. Attend the Seabrook Annex appointment on November 13, 2027.';
const slotB = 'Visit NP-21. Attend the Seabrook Annex appointment on November 14, 2027.';
const statuses = (result: ReturnType<typeof evaluateResearchV3>) => result.tasks.map(({ status }) => status);
const reasons = (result: ReturnType<typeof evaluateResearchV3>) => result.contextDecisions.flatMap(({ reasons }) => reasons.map(({ code }) => code));

test('v3 holds competing appointments when a cancellation uses an ambiguous shared name', async () => {
  const docs = await packet(`${slotA}\nLocation: Gallery A.\n${slotB}\nLocation: Gallery B.`, 'LAST-MINUTE DESK MESSAGE\nThe Seabrook Annex appointment is called off.');
  const result = evaluateResearchV3(docs);
  assert.deepEqual(statuses(result), ['needs_clarification', 'needs_clarification']);
  assert.deepEqual(reasons(result), ['unresolved_cancellation_target', 'unresolved_cancellation_target']);
  assert(result.findings.every(({ evidence }) => evidence.every((citation) => resolveEvidence(docs, citation))));
});

test('v3 scope applies a named cancellation with a date to one occurrence and preserves another', async () => {
  const docs = await packet(`${slotA}\nLocation: Gallery A.\n${slotB}\nLocation: Gallery B.`,
    'The Seabrook Annex appointment on November 13, 2027 has been cancelled.\nPrint the cancellation receipt.');
  const result = evaluateResearchV3(docs);
  assert.deepEqual(statuses(result), ['cancelled', 'ready_for_review', 'ready_for_review']);
  assert.equal(result.contextDecisions[0]?.reasons[0]?.code, 'explicit_cancellation');
  assert.match(result.contextDecisions[0]?.reasons[0]?.evidence[1]?.quote ?? '', /has been cancelled/);
});

test('v3 distinguishes a scoped named cancellation from a vague date-only cancellation', async () => {
  const docs = await packet('Attend the Lantern Hall appointment on November 13, 2027.', 'A notice says the appointment on November 13, 2027 is cancelled.');
  const result = evaluateResearchV3(docs);
  assert.deepEqual(statuses(result), ['needs_clarification']);
  assert.deepEqual(reasons(result), ['unresolved_cancellation_target']);
  const named = await packet('Attend the Lantern Hall appointment on November 13, 2027.', 'The Lantern Hall appointment is cancelled.');
  assert.deepEqual(statuses(evaluateResearchV3(named)), ['cancelled']);
});

test('v3 detects a single submission with two conflicting destinations across documents', async () => {
  const docs = await packet('Submit the authorisation form to South Booking Window.\nPrint the receipt.', 'Submit the authorisation form to the Auditing Counter.');
  const result = evaluateResearchV3(docs);
  assert.deepEqual(statuses(result), ['needs_clarification', 'ready_for_review', 'needs_clarification']);
  const conflict = result.findings.find(({ contextReason }) => contextReason === 'conflicting_destinations');
  assert.equal(conflict?.taskIds.length, 2);
  assert.equal(new Set(conflict?.evidence.map(({ documentId }) => documentId)).size, 2);
});

test('v3 uses an explicit scoped destination correction and carries the original instruction as evidence', async () => {
  const docs = await packet('Reference RF-33. Submit the verification document to Stone Port.\nBring the session slip.',
    'Reference RF-33. Correction: Destination changes from Stone Port to Atrium Office.');
  const result = evaluateResearchV3(docs);
  const revised = result.tasks.find(({ location }) => location === 'Atrium Office');
  assert.equal(revised?.status, 'ready_for_review');
  assert.equal(result.tasks.find(({ location }) => location === 'Stone Port')?.status, 'superseded');
  assert.equal(new Set(revised?.evidence.map(({ documentId }) => documentId)).size, 2);
  assert(revised?.evidence.every((span) => resolveEvidence(docs, span)));
});

test('v3 keeps independently scoped paperwork tasks distinct even when the form names match', async () => {
  const docs = await packet('Reference TR-51. Submit the mileage form to Juniper Desk.', 'Reference TR-52. Submit the mileage form to Map Room Desk.');
  assert.deepEqual(statuses(evaluateResearchV3(docs)), ['ready_for_review', 'ready_for_review']);
});

test('v3 marks a pickup with no assigned location as missing and preserves the exact placeholder', async () => {
  const text = 'Collect the transfer board.\nCollection point = assignment pending.';
  const docs = await packet(text);
  const result = evaluateResearchV3(docs);
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.equal(result.tasks[0]?.location, null);
  const decision = result.contextDecisions[0]?.reasons.find(({ code }) => code === 'missing_required_field');
  assert(decision?.evidence.some(({ quote }) => quote === 'Collection point = assignment pending.'));
});

test('v3 links a pending release across a reference heading without holding the independent paperwork', async () => {
  const docs = await packet('Reservation RS-52 applies to the following action.\nCollect the folding ramp from Redwood Bay.\nBring the packing slip.',
    'RELEASE WORK ORDER / RS-52\nRelease is not currently approved.');
  const result = evaluateResearchV3(docs);
  assert.deepEqual(statuses(result), ['needs_clarification', 'ready_for_review']);
  const pending = result.contextDecisions[0]?.reasons.find(({ code }) => code === 'pending_prerequisite');
  assert(pending?.evidence.some(({ quote }) => quote.includes('not currently approved')));
  assert(pending?.evidence.some(({ quote }) => quote.includes('following action')));
});

test('v3 can preserve a due action when a separate source explicitly confirms its one scoped prerequisite', async () => {
  const first = 'Reference PC-31. Pick up the reacher from Box Window only if the clearance is granted.';
  const matching = await packet(first, 'Clearance record / PC-31\nClearance status: granted.');
  const toReview = evaluateResearchV3(matching);
  assert.deepEqual(statuses(toReview), ['ready_for_review']);
  assert(reasons(toReview).includes('confirmed_prerequisite'));
  const different = await packet(first, 'Clearance record / PC-99\nClearance status: granted.');
  assert.deepEqual(statuses(evaluateResearchV3(different)), ['needs_clarification']);
  const speculative = await packet(first, 'Clearance record / PC-31\nClearance may be granted.');
  assert.deepEqual(statuses(evaluateResearchV3(speculative)), ['needs_clarification']);
});

test('v3 recovers an appointment time absent from the exact model quote and cites the original timing label', async () => {
  const docs = await packet(`${slotA}\nLocation: Glass Room.\nReporting time: 6:25 PM.`);
  const qwenRaw = JSON.stringify({ tasks: [{ line: 1, kind: 'attend', quote: slotA, target: 'Seabrook Annex appointment', date: '2027-11-13', phone: null }] });
  const result = evaluateResearchV3(docs, { qwenRaw });
  assert.equal(result.tasks[0]?.status, 'ready_for_review');
  assert.equal(result.tasks[0]?.time, '18:25');
  assert(result.tasks[0]?.evidence.some(({ quote }) => quote === 'Reporting time: 6:25 PM.'));
});

test('v3 holds a clock conflict from a separate scoped source and an unresolved correction', async () => {
  const docs = await packet(`${slotA}\nTime: 08:40.`, 'Visit NP-20. Reporting time: 09:10.\nVisit NP-20. Correction: the arrival instructions might have changed.');
  const result = evaluateResearchV3(docs);
  assert.deepEqual(statuses(result), ['needs_clarification']);
  assert(reasons(result).includes('contradictory_date_or_time'));
  assert(reasons(result).includes('ambiguous_authority'));
});

test('v3 retains a rejected exact citation with an unsupported model action as a structured decision', async () => {
  const quote = 'Print the courier receipt.';
  const docs = await packet(quote);
  const qwenRaw = JSON.stringify({ tasks: [{ line: 1, kind: 'submit', quote, target: 'courier receipt', date: null, phone: null }] });
  const result = evaluateResearchV3(docs, { qwenRaw });
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0]?.kind, 'print');
  assert.equal(result.rejected[0]?.code, 'unsupported_action');
  assert.equal(result.rejected[0]?.evidence[0]?.quote, quote);
});
