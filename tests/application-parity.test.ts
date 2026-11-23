import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { z } from 'zod';
import { fixtureInputs, loadDevelopmentFixtures } from '../scripts/development-corpus.ts';
import { sourceDocumentSchema } from '../src/contracts.ts';
import { evaluationArchive, systemOutput } from '../src/evaluation.ts';
import { createWorkspaceServer } from '../src/workspace-server.ts';
import { WorkflowStore } from '../src/workflow.ts';

const saved = async (path: string) => JSON.parse(await readFile(new URL(`../benchmark/results/${path}`, import.meta.url), 'utf8'));

test('the M5 compatibility upload path agrees with the frozen evaluator on 24 development and 30 held-out packets', { timeout: 30000 }, async () => {
  const development = (await loadDevelopmentFixtures(true)).map((fixture) => ({ id: fixture.id,
    files: fixtureInputs(fixture).map(({ filename, bytes }) => ({ name: filename, base64: Buffer.from(bytes).toString('base64') })),
  }));
  const heldOut = z.array(z.object({ id: z.string(), documents: z.array(z.object({ filename: z.string(), base64: z.string() })) }))
    .parse(await saved('m5-held-out/sources.json')).map(({ id, documents }) => ({ id, files: documents.map(({ filename, base64 }) => ({ name: filename, base64 })) }));
  const archives = await Promise.all(['m4-development', 'm5-held-out'].map(async (run) => evaluationArchive.parse(await saved(`${run}/predictions.json`))));
  const savedPackets = new Map(archives.flatMap(({ packets }) => packets.map((packet) => [packet.id, packet] as const)));
  const fixtures = [...development, ...heldOut];
  const store = new WorkflowStore(':memory:');
  const server = createWorkspaceServer({ store, example: [], engine: 'm5' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    assert.equal(development.length, 24);
    assert.equal(heldOut.length, 30);
    for (const fixture of fixtures) {
      const response: Response = await fetch(`http://127.0.0.1:${address.port}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ synthetic: true, files: fixture.files }) });
      assert.equal(response.status, 201, fixture.id);
      const { active } = await response.json() as ReturnType<WorkflowStore['workspace']>;
      assert(active, fixture.id);
      assert.equal(active.model, 'indexed-logistics-rules-v2', fixture.id);
      const predicted = savedPackets.get(fixture.id);
      assert(predicted?.systems.rule_only, fixture.id);
      const { preGateTasks: _drafts, ...expected } = predicted.systems.rule_only;
      assert.deepEqual(sourceDocumentSchema.array().parse(active.documents), predicted.documents, fixture.id);
      assert.deepEqual(systemOutput.parse(active), expected, fixture.id);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    store.close();
  }
});

test('default v3 upload matches the frozen outputs and context decisions on 34 shared packets', { timeout: 30000 }, async () => {
  const cohorts = [
    { result: 'm56-exposed', fixtures: 'research-v2/new-cohort/sources.json', count: 16 },
    { result: 'm56-new-cohort', fixtures: 'research-v3/cohort/sources.json', count: 18 },
  ];
  const packetSchema = z.object({ id: z.string(), documents: sourceDocumentSchema.array(), systems: z.object({ v3_rules: systemOutput }) });
  const fixtureSchema = z.object({ id: z.string(), documents: z.array(z.object({ filename: z.string(), base64: z.string() })) });
  const loadCohort = async ({ result, fixtures, count }: typeof cohorts[number]) => {
    const source = JSON.parse(await readFile(new URL(`../benchmark/${fixtures}`, import.meta.url), 'utf8'));
    const predictions = z.object({ packets: packetSchema.array().length(count) }).parse(await saved(`${result}/predictions.json`));
    const context = z.array(z.object({ id: z.string(), rules: z.array(z.unknown()) })).length(count).parse(await saved(`${result}/context-decisions.json`));
    return fixtureSchema.array().length(count).parse(source).map((fixture) => ({
      ...fixture, prediction: predictions.packets.find(({ id }) => id === fixture.id), context: context.find(({ id }) => id === fixture.id)?.rules,
    }));
  };
  const fixtures = (await Promise.all(cohorts.map(loadCohort))).flat();
  const store = new WorkflowStore(':memory:');
  const server = createWorkspaceServer({ store, example: [] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    for (const fixture of fixtures) {
      const files = fixture.documents.map(({ filename, base64 }) => ({ name: filename, base64 }));
      const response: Response = await fetch(`http://127.0.0.1:${address.port}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ synthetic: true, files }) });
      assert.equal(response.status, 201, fixture.id);
      const { active } = await response.json() as { active: { model: string; documents: unknown; contextDecisions: unknown } };
      assert(fixture.prediction && fixture.context, fixture.id);
      assert.equal(active.model, 'packet-context-v3-experimental', fixture.id);
      assert.deepEqual(sourceDocumentSchema.array().parse(active.documents), fixture.prediction.documents, fixture.id);
      assert.deepEqual(systemOutput.parse(active), fixture.prediction.systems.v3_rules, fixture.id);
      assert.deepEqual(active.contextDecisions, fixture.context, fixture.id);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    store.close();
  }
});
