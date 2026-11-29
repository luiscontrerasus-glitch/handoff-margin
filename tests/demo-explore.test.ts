import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadHarborDemo } from '../scripts/harbor-demo.ts';
import { createDemoExplore, experimentList, scenarioList } from '../src/demo-explore.ts';
import { resolveEvidence } from '../src/documents.ts';

test('all six scenarios run v3 on independent fictional documents and preserve exact evidence', async () => {
  const explore = createDemoExplore(await loadHarborDemo());
  const samples = await Promise.all(scenarioList.map(({ id }) => explore.scenario(id)));
  assert.equal(new Set(samples.map(({ documents }) => documents[0]!.filename)).size, 6);
  for (const { audit } of samples) {
    assert.equal(audit.model, 'packet-context-v3-experimental');
    assert(audit.tasks.length && audit.tasks.every(({ evidence }) => evidence.every((span) => resolveEvidence(audit.documents, span))));
  }
  assert(samples[1]!.audit.tasks.every(({ status }) => status === 'ready_for_review'));
  assert(samples[2]!.audit.findings.some(({ category }) => category === 'time'));
  assert(samples[3]!.audit.findings.some(({ code, category }) => code === 'missing_detail' && category === 'location'));
  assert.deepEqual(samples[4]!.audit.tasks.map(({ status }) => status), ['cancelled', 'ready_for_review']);
  assert(samples[5]!.audit.findings.some(({ contextReason }) => contextReason === 'pending_prerequisite'));
  assert(samples[5]!.audit.tasks.some(({ kind, status, date }) => kind === 'submit' && status === 'ready_for_review' && date === '2027-11-18'));
  assert.throws(() => explore.scenario('custom'), { status: 400 });
});

test('the playground recomputes actual v3 decisions and retains changed facts even when eligibility is unchanged', async () => {
  const explore = createDemoExplore([]);
  const options = [
    ['date', 'later', ['ready_for_review']],
    ['date', 'conflict', ['needs_clarification']],
    ['destination', 'conflict', ['needs_clarification', 'needs_clarification']],
    ['pickup', 'missing', ['needs_clarification']],
    ['cancel', 'named', ['cancelled']],
    ['cancel', 'vague', ['needs_clarification']],
    ['correction', 'scoped', ['superseded', 'ready_for_review']],
    ['correction', 'uncertain', ['needs_clarification']],
    ['actor', 'staff', ['ready_for_review']],
    ['prerequisite', 'granted', ['ready_for_review']],
    ['prerequisite', 'other', ['needs_clarification']],
  ] as const;
  assert.equal(experimentList.flatMap(({ options }) => options).length, options.length);
  for (const [id, option, expected] of options) {
    const { original, modified, expectation } = await explore.compare(id, option);
    assert.deepEqual(modified.tasks.map(({ status }) => status), expected);
    assert.notDeepEqual(original.documents.map(({ digest }) => digest), modified.documents.map(({ digest }) => digest));
    for (const { reasons } of modified.contextDecisions) {
      assert(reasons.every(({ evidence }) => evidence.length && evidence.every((span) => resolveEvidence(modified.documents, span))));
    }
    if (id === 'actor') assert.match(expectation ?? '', /staff-only.*excluded/);
    if (option === 'later') assert.deepEqual([original.tasks[0]?.date, modified.tasks[0]?.date], ['2027-11-13', '2027-11-15']);
  }
  await assert.rejects(explore.compare('cancel', 'other'), { status: 400 });
});

test('playground queue and rate limits bound execution and recover', async () => {
  let now = 1000;
  const explore = createDemoExplore([], () => now);
  const first = [explore.compare('date', 'later'), explore.compare('date', 'later')];
  await assert.rejects(explore.compare('date', 'later'), { status: 429 });
  await Promise.all(first);
  for (let attempt = 0; attempt < 22; attempt += 1) await explore.compare('date', 'later');
  await assert.rejects(explore.compare('date', 'later'), { status: 429 });
  now += 1000;
  await explore.compare('date', 'later');
});

test('the Research Lab snapshot is derived exactly from all six archives', async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build-research-lab.mjs', import.meta.url))]);
  const { cohorts, cases } = JSON.parse(await readFile(new URL('../web/research-data.json', import.meta.url), 'utf8'));
  assert.equal(cohorts.length, 6);
  assert.deepEqual(
    [[cohorts[0], 'rule_only'], [cohorts[1], 'rule_only'], [cohorts[5], 'v2_rules'], [cohorts[5], 'v3_rules']]
      .map(([cohort, id]) => {
        const { retained, incorrect } = cohort.systems.find((row: { id: string }) => row.id === id);
        return [retained.numerator, retained.denominator, incorrect.numerator, incorrect.denominator];
      }),
    [[28, 28, 0, 24], [1, 35, 4, 30], [13, 19, 10, 18], [16, 19, 1, 18]],
  );
  assert.deepEqual(cases.map(({ category }: { category: string }) => category), ['matched', 'unsupported_eligible', 'unsupported_eligible', 'valid_blocked', 'valid_omitted']);
});
