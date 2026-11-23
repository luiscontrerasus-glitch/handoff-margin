import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createLocalModel } from '../src/model.ts';
import { extractPacket } from '../src/pipeline.ts';
import { evaluationArchive, scoreArchive } from '../src/evaluation.ts';
import { loadSmokePackets } from '../scripts/synthetic-packets.ts';

test('offline scoring separates proposal detection, valid blocking, unsafe eligibility, and citation validity', async () => {
  const [packet] = await loadSmokePackets();
  const labels = JSON.parse(await readFile(new URL('../benchmark/labels/smoke-appointments.json', import.meta.url), 'utf8'));
  const model = await createLocalModel();
  const verified = await extractPacket(packet!.documents, model);
  const unsafe = { ...verified, tasks: verified.tasks.map((task) => task.kind === 'print'
    ? { ...task, status: 'needs_clarification' }
    : { ...task, status: 'ready_for_review' }) };
  const archive = evaluationArchive.parse({ version: 1, model: model.name, trainingDigest: model.trainingDigest, run: 'test', packets: [{
    id: packet!.id, documents: verified.documents, systems: { complete: verified, without_evidence_gate: unsafe },
  }] });
  const score = scoreArchive(archive, [labels], 'smoke');
  const full = score.systems.find(({ system }) => system === 'complete')!;
  const bypass = score.systems.find(({ system }) => system === 'without_evidence_gate')!;
  assert.deepEqual(full.metrics.proposalRecall, { numerator: 3, denominator: 3, value: 1 });
  assert.deepEqual(full.metrics.retained, { numerator: 1, denominator: 1, value: 1 });
  assert.equal(full.findings['contradiction:date']?.recall.value, 1);
  assert.equal(full.metrics.citationSupport.value, 1);
  assert.equal(bypass.metrics.wrongEligiblePer100.numerator, 2);
  assert.equal(bypass.metrics.falseBlocked.numerator, 1);
  assert.equal(bypass.metrics.unsafeWithheld.numerator, 0);
  assert.equal(bypass.errors.unresolved_eligible, 2);
  assert.equal(score.provisionalPackets, 1);
});
