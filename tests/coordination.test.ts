import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectCoordination } from '../src/coordination.ts';
import { renderHandoff } from '../src/handoff-print.ts';
import { createDemoExplore } from '../src/demo-explore.ts';
import { resolveEvidence } from '../src/documents.ts';
import { WorkflowStore } from '../src/workflow.ts';

test('timeline projects only approved tasks, preserves established dates and labels deadlines with exact evidence', async (t) => {
  const store = new WorkflowStore(':memory:');
  t.after(() => store.close());
  const sample = await createDemoExplore([]).scenario('riverside');
  const { active } = store.storePacket(sample.audit, sample.documents, sample.label);
  assert(active);
  const appointment = active.tasks.find(({ kind }) => kind === 'attend')!;
  const paperwork = active.tasks.find(({ kind }) => kind === 'submit')!;
  const receipt = active.tasks.find(({ kind }) => kind === 'bring')!;
  const held = active.tasks.find(({ kind }) => kind === 'pick_up')!;
  assert.equal(projectCoordination(active).tasks.length, 0);
  assert.throws(() => store.apply(active.id, held.id, { action: 'approve' }), { status: 409 });
  for (const id of [appointment.id, paperwork.id, receipt.id]) store.apply(active.id, id, { action: 'approve' });
  const projection = projectCoordination(store.workspace().active!);
  assert.deepEqual(projection.tasks.map(({ id, date, time, deadline }) => [id, date, time, deadline]), [
    [paperwork.id, null, null, '2027-11-18'], [appointment.id, '2027-11-19', '10:30', null], [receipt.id, null, null, null],
  ]);
  assert(projection.tasks[0]?.evidence.some(({ quote }) => quote === 'Reference RV-85. Deadline: November 18, 2027.'));
  assert(projection.tasks.every(({ evidence }) => evidence.every((ref) => resolveEvidence(active.documents, ref))));
  assert.match(projection.questions[0]!.question, /prerequisite/);
  const printed = renderHandoff({ ...store.workspace().active!, label: '<Fictional & "safe">' });
  assert.match(printed, /&lt;Fictional &amp; &quot;safe&quot;&gt;/);
  assert.match(printed, /Due Nov 18, 2027/);
  assert.match(printed, /Unscheduled/);
  assert(projection.questions.some(({ evidence }) => evidence.some(({ quote }) => quote === 'Clearance status: pending.')));
});

test('reassignment is restricted to the current approved, assigned and unfinished fictional task', async (t) => {
  const store = new WorkflowStore(':memory:');
  t.after(() => store.close());
  const sample = await createDemoExplore([]).scenario('willow');
  const packet = store.storePacket(sample.audit, sample.documents, sample.label).active!;
  const task = packet.tasks[0]!;
  const action = (caregiver: string) => ({ action: 'reassign', caregiver });
  assert.throws(() => store.apply(packet.id, task.id, action('Morgan Brooks')), { status: 409 });
  store.apply(packet.id, task.id, { action: 'approve' });
  assert.throws(() => store.apply(packet.id, task.id, action('Morgan Brooks')), { status: 409 });
  store.apply(packet.id, task.id, { action: 'assign', caregiver: 'Avery Chen' });
  assert.throws(() => store.apply(packet.id, task.id, action('Someone outside the demo')), { status: 400 });
  assert.throws(() => store.apply(packet.id, task.id, { ...action('Morgan Brooks'), note: 'Extra input' }), { status: 400 });
  store.apply(packet.id, task.id, action('Morgan Brooks'));
  store.apply(packet.id, task.id, action('Morgan Brooks'));
  store.apply(packet.id, task.id, { action: 'complete' });
  assert.throws(() => store.apply(packet.id, task.id, action('Avery Chen')), { status: 409 });
  const complete = store.workspace().active!.tasks[0]!;
  assert.deepEqual([complete.workflowStatus, complete.assignee], ['completed', 'Morgan Brooks']);
  assert.deepEqual(complete.history.map(({ type }) => type), ['approved', 'assigned', 'reassigned', 'completed']);
});
