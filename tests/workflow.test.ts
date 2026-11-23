import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLocalModel } from '../src/model.ts';
import { extractPacket } from '../src/pipeline.ts';
import { readSyntheticUpload } from '../src/workspace-server.ts';
import { WorkflowStore } from '../src/workflow.ts';

const model = await createLocalModel();
const input = (filename: string, text: string) => ({ filename, bytes: Buffer.from(text) });

test('writes approvals, original bytes, assignments, and completion to SQLite across a process reopen', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'carerelay-workflow-'));
  const dbPath = join(directory, 'workspace.sqlite');
  const documents = [input('synthetic.txt', 'Print the intake form.')];
  const audit = await extractPacket(documents, model);
  let store = new WorkflowStore(dbPath);
  try {
    const packet = store.storePacket(audit, documents, 'First packet').active!;
    const task = packet.tasks[0]!;
    assert.throws(() => store.apply(packet.id, task.id, { action: 'assign', caregiver: 'Avery Chen' }), /Approve this task/);
    store.apply(packet.id, task.id, { action: 'approve' });
    store.apply(packet.id, task.id, { action: 'approve' });
    store.apply(packet.id, task.id, { action: 'assign', caregiver: 'Avery Chen' });
    store.apply(packet.id, task.id, { action: 'complete' });
    store.close();
    store = new WorkflowStore(dbPath);
    const reopened = store.workspace().active!;
    assert.equal(reopened.id, packet.id);
    assert.equal(reopened.tasks[0]?.workflowStatus, 'completed');
    assert.equal(reopened.tasks[0]?.assignee, 'Avery Chen');
    assert.deepEqual(reopened.tasks[0]?.history.map(({ type }) => type), ['approved', 'assigned', 'completed']);
    assert.deepEqual(Buffer.from(store.original(packet.id, 'document-1').bytes), documents[0]!.bytes);
    const retry = store.storePacket(audit, documents, 'Same content').active!;
    assert.equal(retry.id, packet.id);
    assert.equal(retry.tasks[0]?.workflowStatus, 'completed');
  } finally {
    store.close();
    await Promise.all(['', '-wal', '-shm'].map((suffix) => rm(`${dbPath}${suffix}`, { force: true })));
    await rmdir(directory);
  }
});

test('rejects stale packets, fabricated approval state, and missing or invalid evidence', async () => {
  const store = new WorkflowStore(':memory:');
  const first = [input('one.txt', 'Print the intake form.')];
  const second = [input('two.txt', 'Print the house rules packet.')];
  const third = [input('three.txt', 'Print the transport permit.')];
  try {
    const original = store.storePacket(await extractPacket(first, model), first, 'Original').active!;
    const oldTask = original.tasks[0]!;
    store.storePacket(await extractPacket(second, model), second, 'Another packet');
    assert.throws(() => store.apply(original.id, oldTask.id, { action: 'approve' }), /no longer open/);
    const missing = await extractPacket(third, model);
    missing.tasks[0]!.evidence = [];
    const noEvidence = store.storePacket(missing, third, 'Missing evidence').active!;
    assert.throws(() => store.apply(noEvidence.id, noEvidence.tasks[0]!.id, { action: 'approve' }), /cannot enter the handoff/);
    store.open(original.id);
    assert.throws(() => store.apply(original.id, oldTask.id, { action: 'assign', caregiver: 'Avery Chen', status: 'approved' }), /action is invalid/);
    assert.throws(() => store.apply(original.id, oldTask.id, { action: 'complete' }), /Assign this task/);
  } finally { store.close(); }
});

test('accepts only explicitly marked synthetic PDF and text uploads with canonical encodings', () => {
  const valid = { name: 'example.txt', base64: Buffer.from('Print the transport form.').toString('base64') };
  assert.equal(readSyntheticUpload({ synthetic: true, files: [valid] })[0]?.filename, valid.name);
  assert.throws(() => readSyntheticUpload({ synthetic: false, files: [valid] }), /confirm they are fictional/);
  assert.throws(() => readSyntheticUpload({ synthetic: true, files: [{ ...valid, name: '../example.txt' }] }), /Choose one or two/);
  assert.throws(() => readSyntheticUpload({ synthetic: true, files: [{ ...valid, base64: 'ab!c' }] }), /contents could not be read/);
});
