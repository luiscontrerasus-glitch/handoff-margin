import assert from 'node:assert/strict';
import { test } from 'node:test';
import { citeLine, parsePacket, resolveEvidence } from '../src/documents.ts';
import { extractRuleCandidates, verifyHybrid } from '../src/hybrid.ts';
import { normalizedCandidateText } from '../src/logistics.ts';
import { createLocalModel } from '../src/model.ts';
import { verifyCandidates } from '../src/pipeline.ts';
import { projectQwenResponse } from '../src/qwen-projection.ts';

const source = (text: string) => parsePacket([{ filename: 'fictional.txt', bytes: Buffer.from(text) }]);

test('email paperwork preserves the recipient from the source and withholds a missing destination', async () => {
  const documents = await source('Please email the application form to the reception desk.\nEmail the loan receipt.\nEmail a copy of the parking permit to admin@office.example.');
  const result = verifyCandidates(documents, extractRuleCandidates(documents));
  assert.deepEqual(result.tasks.map(({ status, location }) => [status, location]), [
    ['ready_for_review', 'the reception desk'], ['needs_clarification', null], ['ready_for_review', 'admin@office.example'],
  ]);
  assert.equal(result.tasks[0]?.evidence[0]?.quote, 'Please email the application form to the reception desk.');
  assert.deepEqual(result.decisions[1]?.missingInformation, ['location']);
});

test('directive wrappers preserve clinical exclusions, history, negation, and conditions', async () => {
  const documents = await source([
    'Previous instructions:', 'Please email the archived form to the office.', 'Current instructions:',
    'The caregiver previously emailed the form to the office.', 'Please do not email the loan form to the office.',
    'You should email the medication records to the office.', 'Only if the desk reopens, please email the visitor form to the office.',
    'The patient should return the signed authorization form to reception.',
  ].join('\n'));
  const audit = verifyCandidates(documents, extractRuleCandidates(documents));
  assert.deepEqual(audit.tasks.map(({ kind, status, target }) => [kind, status, target]), [
    ['submit', 'needs_clarification', 'the visitor form'], ['submit', 'ready_for_review', 'the signed authorization form'],
  ]);
  assert.deepEqual(audit.decisions[0]?.conditions, ['Only if the desk reopens']);
});

test('polite and role-directed prohibitions still block an otherwise supported email action', async () => {
  const documents = await source('Email the application form to the reception desk.\nPlease do not email the application form to the reception desk.\nPrint the parking permit.\nThe caregiver must not print the parking permit.');
  const audit = verifyCandidates(documents, extractRuleCandidates(documents));
  assert.deepEqual(audit.tasks.map(({ status }) => status), ['cancelled', 'cancelled']);
});

test('normalized optional candidates improve layout recognition without dropping a source condition', async () => {
  const documents = await source('1. Print out the visitor permit.\nTake along the transit voucher to the service desk.\nIf the desk reopens on December 4, 2026, bring the visitor form.');
  const model = await createLocalModel('normalized');
  const predictions = await model.predict(documents, new AbortController().signal) as ReturnType<typeof extractRuleCandidates>;
  assert.deepEqual(predictions.filter(({ evidence }) => evidence.line < 3).map(({ kind }) => kind), ['print', 'bring']);
  assert.equal(normalizedCandidateText(documents[0]!.lines[2]!.text), 'bring the visitor form');
  const result = verifyHybrid(documents, extractRuleCandidates(documents), predictions);
  assert.deepEqual(result.tasks.map(({ kind, status }) => [kind, status]), [
    ['print', 'ready_for_review'], ['bring', 'ready_for_review'], ['bring', 'needs_clarification'],
  ]);
  assert.deepEqual(result.decisions[2]?.conditions, ['If the desk reopens on December 4, 2026']);
  assert.equal(result.tasks[0]?.evidence[0]?.quote, '1. Print out the visitor permit.');
});

test('case-only reattachment retains the model attempt and uses original offsets and text', async () => {
  const documents = await source('• Please Print the registration form.');
  const [proposal] = projectQwenResponse(documents, { tasks: [{ line: 1, kind: 'print', quote: 'print the registration form.', target: 'registration form', date: null, phone: null }] });
  assert.equal(resolveEvidence(documents, proposal!.rawCandidate.evidence), undefined);
  assert.equal(proposal?.reattachment?.attemptedQuote, 'print the registration form.');
  assert.equal(proposal?.verifiedCandidate.evidence.start, 9);
  assert.equal(proposal?.verifiedCandidate.evidence.quote, 'Print the registration form.');
  assert.equal(verifyCandidates(documents, [proposal!.verifiedCandidate]).tasks[0]?.status, 'ready_for_review');
});

test('a uniquely complete adjacent quotation can be reattached within its document page', async () => {
  const documents = await source('Bring the signed\nregistration form to the office.\nPrint the parking permit.');
  const row = { line: 2, kind: 'print' as const, quote: 'print the parking permit.', target: 'parking permit', date: null, phone: null };
  const [proposal] = projectQwenResponse(documents, { tasks: [row] });
  assert.equal(proposal?.reattachment?.method, 'unique_adjacent_full_line');
  assert.equal(proposal?.reattachment?.declared.line, 2);
  assert.equal(proposal?.verifiedCandidate.evidence.line, 3);
  assert.equal(verifyCandidates(documents, [proposal!.verifiedCandidate]).tasks[0]?.status, 'ready_for_review');

  const repeated = await source('Print the parking permit.\nRegistration sheet\nPrint the parking permit.');
  const separate = await parsePacket([
    { filename: 'packet-a.txt', bytes: Buffer.from('Registration sheet') },
    { filename: 'packet-b.txt', bytes: Buffer.from('Print the parking permit.') },
  ]);
  assert.equal(projectQwenResponse(repeated, { tasks: [row] })[0]?.reattachment, null);
  assert.equal(projectQwenResponse(separate, { tasks: [{ ...row, line: 1 }] })[0]?.reattachment, null);
});

test('ambiguous case matches and semantic substitutions cannot obtain valid anchors', async () => {
  const documents = await source('Print the form. PRINT THE FORM.\nPrint the reception form.');
  const reports = projectQwenResponse(documents, { tasks: [
    { line: 1, kind: 'print', quote: 'print the form.', target: 'form', date: null, phone: null },
    { line: 2, kind: 'print', quote: 'Print the surgical form.', target: 'form', date: null, phone: null },
    { line: 2, kind: 'bring', quote: 'print the reception form.', target: 'form', date: null, phone: null },
  ] });
  assert.equal(reports[0]?.reattachment, null);
  assert.equal(reports[1]?.reattachment, null);
  assert.equal(reports[2]?.reattachment?.method, 'unique_ascii_case_match');
  const audit = verifyCandidates(documents, reports.map(({ verifiedCandidate }) => verifiedCandidate));
  assert.deepEqual(audit.decisions.map(({ evidenceValidity }) => evidenceValidity), ['invalid_citation', 'invalid_citation', 'unsupported_action']);
  assert.equal(audit.tasks.length, 0);
});

test('hybrid coalesces equal claims and keeps conflicting model fields out of review', async () => {
  const documents = await source('Visit X-4. Attend the Elm Clinic appointment on June 8, 2027.');
  const rules = extractRuleCandidates(documents);
  const duplicate = { ...rules[0]!, date: '2027-06-08', confidence: 0.99 };
  const incorrect = { ...rules[0]!, date: '2027-06-09', confidence: 1 };
  const result = verifyHybrid(documents, rules, [duplicate, incorrect]);
  assert.deepEqual(result.contributors, [['rules', 'model'], ['model']]);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0]?.date, 'June 8, 2027');
  assert.equal(result.tasks[0]?.status, 'needs_clarification');
  assert.equal(result.decisions[1]?.evidenceValidity, 'unsupported_field');
  assert.equal(result.decisions[0]?.reasonCodes.includes('unsupported_field'), true);
  assert.deepEqual(result.disputedTaskIds, [result.tasks[0]!.id]);
});

test('hybrid rejects unrelated actions and invalid citations without leaking their details', async () => {
  const documents = await source('Print the eligible paperwork.');
  const rules = extractRuleCandidates(documents);
  const document = documents[0]!;
  const evidence = citeLine(document, document.lines[0]!);
  const audit = verifyHybrid(documents, rules, [
    { kind: 'bring', evidence, date: null, phone: null },
    { kind: 'print', evidence: { ...evidence, quote: 'Print the invented paperwork.' }, date: '2027-06-08', phone: null },
  ]);
  assert.equal(audit.tasks.length, 1);
  assert.equal(audit.tasks[0]?.status, 'ready_for_review');
  assert.equal(audit.tasks[0]?.date, null);
  assert.deepEqual(audit.decisions.map(({ evidenceValidity }) => evidenceValidity), ['supported', 'unsupported_action', 'invalid_citation']);
});
