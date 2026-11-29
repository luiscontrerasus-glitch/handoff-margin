import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { loadHarborDemo } from '../scripts/harbor-demo.ts';
import type { Extractor } from '../src/contracts.ts';
import { DemoSessions } from '../src/demo-sessions.ts';
import { extractContextPacket } from '../src/research-v3/pipeline.ts';
import { createWorkspaceServer } from '../src/workspace-server.ts';
import { WorkflowStore } from '../src/workflow.ts';

test('local workspace protects writes and rejects uploads without fictional-data confirmation', async () => {
  const store = new WorkflowStore(':memory:');
  const server = createWorkspaceServer({ store, example: [] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    assert.equal(address.address, '127.0.0.1');
    const url = `http://127.0.0.1:${address.port}`;
    const homepage = await fetch(url);
    assert.equal(homepage.status, 200);
    assert.equal(homepage.headers.get('cache-control'), 'no-store');
    assert.equal(homepage.headers.get('x-content-type-options'), 'nosniff');
    assert.match(homepage.headers.get('content-security-policy') ?? '', /default-src 'self'.*frame-ancestors 'none'/);
    await homepage.text();

    const payload = { synthetic: false, files: [{ name: 'example.txt', base64: Buffer.from('Print the practice form.').toString('base64') }] };
    const upload = (headers: Record<string, string>, synthetic = false) => fetch(`${url}/api/upload`, {
      method: 'POST', headers, body: JSON.stringify({ ...payload, synthetic }),
    });
    const unconfirmed = await upload({ 'Content-Type': 'application/json' });
    assert.equal(unconfirmed.status, 400);
    const wrongFormat = await upload({ 'Content-Type': 'text/plain' }, true);
    assert.equal(wrongFormat.status, 415);
    const outsideOrigin = await upload({ 'Content-Type': 'application/json', Origin: 'https://outside.example' }, true);
    assert.equal(outsideOrigin.status, 403);
    assert.equal(store.workspace().active, null);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    store.close();
  }
});

async function localServer(t: TestContext, server: ReturnType<typeof createWorkspaceServer>) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

const packetUpload = (name: string) => ({ synthetic: true, files: [{ name, base64: Buffer.from('Print the practice form.').toString('base64') }] });

test('sample-only delivery isolates visitors and refuses inputs that could create private records', async (t) => {
  const example = await loadHarborDemo();
  const origin = new URL('https://demo.example.test');
  const demo = new DemoSessions(origin, example, await extractContextPacket(example), 2);
  const url = await localServer(t, createWorkspaceServer({ demo, example }));
  // Model the edge forwarding the canonical public Host to the internal listener.
  const access = (path: string, cookie?: string, body?: unknown, suppliedOrigin = origin.origin) => new Promise<Response>((resolve, reject) => {
    const req = request(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Host: origin.host, ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { Origin: suppliedOrigin, 'Content-Type': 'application/json' }) },
    }, async (res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of res) chunks.push(Buffer.from(chunk));
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          for (const item of [value].flat()) if (item) headers.append(key, item);
        }
        resolve(new Response(new Uint8Array(Buffer.concat(chunks)), { status: res.statusCode, headers }));
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  assert.equal((await fetch(`${url}/api/workspace`)).status, 403);
  assert.equal((await access('/api/example', undefined, {}, 'https://outside.example')).status, 403);
  assert.equal((await access('/api/scenarios', undefined, { id: 'willow' }, 'https://outside.example')).status, 403);
  assert.equal((await access('/api/playground', undefined, { experiment: 'date', option: 'later' }, 'https://outside.example')).status, 403);
  assert.equal((await access('/api/scenarios', undefined, { id: 'willow', text: 'extra data' })).status, 400);
  assert.equal((await access('/api/playground', undefined, { experiment: 'date', option: 'later', text: 'extra data' })).status, 400);
  assert.equal((await access('/api/playground', undefined, { experiment: 'date', option: 'named' })).status, 400);
  assert.equal((await access('/api/playground', undefined, { experiment: 'date', option: 'x'.repeat(560) })).status, 413);
  const playground = await access('/api/playground', undefined, { experiment: 'cancel', option: 'named' });
  assert.equal(playground.headers.get('set-cookie'), null);
  assert.equal((await playground.json()).modified.tasks[0].status, 'cancelled');
  assert.equal((await access('/api/upload', undefined, packetUpload('other.txt'))).status, 403);
  assert.deepEqual((await (await access('/api/workspace')).json()).packets, []);
  assert.equal((await access('/api/example', undefined, { name: 'other packet' })).status, 400);
  const first = await access('/api/example', undefined, {});
  assert.equal(first.status, 201);
  const cookieHeader = first.headers.get('set-cookie') ?? '';
  assert.match(cookieHeader, /^__Host-handoff-demo=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=1800; Secure$/);
  const firstCookie = cookieHeader.split(';')[0]!;
  const firstWorkspace = await first.json() as ReturnType<WorkflowStore['workspace']>;
  const packet = firstWorkspace.active!;
  const ready = packet.tasks.find(({ workflowStatus }) => workflowStatus === 'ready_for_review')!;
  const held = packet.tasks.find(({ workflowStatus }) => workflowStatus === 'needs_clarification')!;
  const firstRoute = `/api/packets/${packet.id}/tasks/${ready.id}`;
  const firstSource = `/api/packets/${packet.id}/sources/document-1`;
  const original = await access(firstSource, firstCookie);
  assert.equal(original.status, 200);
  assert.match(original.headers.get('content-disposition') ?? '', /^attachment;/);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), example[0]!.bytes);

  const second = await access('/api/example', undefined, {});
  const secondCookie = second.headers.get('set-cookie')!.split(';')[0]!;
  assert.notEqual(secondCookie, firstCookie);
  assert.equal((await access('/api/example', undefined, {})).status, 503);
  assert.equal((await access(firstSource)).status, 404);
  assert.equal((await access(firstSource, secondCookie)).status, 404);
  const print = `/api/packets/${packet.id}/handoff`;
  assert.equal((await access(print)).status, 404);
  assert.equal((await access(print, secondCookie)).status, 404);
  const beforeApproval = await access(print, firstCookie);
  assert.match(await beforeApproval.text(), /No tasks have been approved/);
  assert.equal((await access(firstRoute, secondCookie, { action: 'approve' })).status, 409);
  assert.equal((await access(`/api/packets/${packet.id}/tasks/${held.id}`, firstCookie, { action: 'record_clarification', statement: 'Private note' })).status, 403);
  const heldRoute = `/api/packets/${packet.id}/tasks/${held.id}`;
  for (const action of [
    { action: 'approve' }, { action: 'assign', caregiver: 'Avery Chen' },
    { action: 'reassign', caregiver: 'Morgan Brooks' }, { action: 'complete' },
  ]) assert.equal((await access(heldRoute, firstCookie, action)).status, 409);
  assert.equal((await access(firstRoute, firstCookie, { action: 'assign', caregiver: 'Avery Chen' })).status, 409);
  for (const action of [{ action: 'approve' }, { action: 'assign', caregiver: 'Avery Chen' }, { action: 'complete' }, { action: 'complete' }]) {
    assert.equal((await access(firstRoute, firstCookie, action)).status, 200);
  }
  const switched = await access('/api/scenarios', firstCookie, { id: 'willow' });
  assert.equal(switched.headers.get('set-cookie'), null);
  const willow = (await switched.json()).active;
  assert.equal(willow.label, 'Willow Entrance');
  assert.equal((await access(print, firstCookie)).status, 404);
  assert.equal((await access(`/api/packets/${willow.id}/open`, secondCookie, {})).status, 404);
  assert.equal((await access(`/api/packets/${willow.id}/sources/document-1`, secondCookie)).status, 404);
  assert.equal((await access(firstRoute, firstCookie, { action: 'reassign', caregiver: 'Morgan Brooks' })).status, 409);
  const previous = await (await access(`/api/packets/${packet.id}/open`, firstCookie, {})).json();
  assert.equal(previous.coordination.tasks[0].status, 'completed');
  const exported = await access(print, firstCookie);
  const printable = await exported.text();
  assert.match(exported.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(exported.headers.get('cache-control'), 'no-store');
  assert.match(printable, /Approved tasks.*Completed.*Avery Chen.*Unresolved questions/s);
  assert.doesNotMatch(printable.split('Unresolved questions')[0]!, /Lobby Office|East Lobby|transfer board/);
  await access('/api/scenarios', firstCookie, { id: 'willow' });
  const reopened = await (await access('/api/example', firstCookie, {})).json() as ReturnType<WorkflowStore['workspace']>;
  assert.deepEqual(reopened.active!.tasks.find(({ id }) => id === ready.id)?.history.map(({ type }) => type), ['approved', 'assigned', 'completed']);
  const other = await (await access('/api/workspace', secondCookie)).json() as ReturnType<WorkflowStore['workspace']>;
  assert.notEqual(other.active?.id, packet.id);
  assert.equal(other.active?.tasks.find(({ id }) => id === ready.id)?.workflowStatus, 'ready_for_review');
});

test('expired demo sessions drop their work and release capacity', async (t) => {
  const example = await loadHarborDemo();
  const demo = new DemoSessions(null, example, await extractContextPacket(example), 1, 300);
  const url = await localServer(t, createWorkspaceServer({ demo, example }));
  const first = demo.start();
  const cookie = first.cookie!.split(';')[0]!;
  const id = first.store.workspace().active?.id;
  const getHandoff = () => fetch(`${url}/api/packets/${id}/handoff`, { headers: { Cookie: cookie } });
  assert.equal((await getHandoff()).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 310));
  assert.equal(demo.get(cookie), undefined);
  assert.equal((await getHandoff()).status, 404);
  const next = demo.start(cookie);
  assert.notEqual(next.store.workspace().active?.id, id);
  assert.notEqual(next.cookie, first.cookie);
});

test('interrupted analysis and a rejected concurrent request leave the previous packet active', async (t) => {
  const store = new WorkflowStore(':memory:');
  t.after(() => store.close());
  const example = await loadHarborDemo();
  const audit = await extractContextPacket(example);
  const original = store.storePacket(audit, example, 'Harbor Home demo').active!.id;
  const { promise: started, resolve: signalStarted } = Promise.withResolvers<void>();
  const { promise: release, resolve: finish } = Promise.withResolvers<void>();
  const { promise: closed, resolve: signalClosed } = Promise.withResolvers<void>();
  const model: Extractor = { name: 'interruption-test', async predict() { signalStarted(); await release; return []; } };
  const server = createWorkspaceServer({ store, example, model });
  server.on('request', (req, res) => { if (req.url === '/api/upload') res.once('close', signalClosed); });
  const url = await localServer(t, server);
  const send = (path: string, body: unknown, signal?: AbortSignal) => fetch(`${url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const controller = new AbortController();
  const request = send('/api/upload', packetUpload('interrupted.txt'), controller.signal).catch((error: Error) => error);
  await started;
  try {
    assert.equal((await send('/api/example', {})).status, 409);
    controller.abort();
    await closed;
    assert.equal((await request as Error).name, 'AbortError');
  } finally { finish(); }
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(store.workspace().active?.id, original);
  assert.equal(store.workspace().packets.length, 1);
});

test('a database write failure rolls back the new packet and returns a generic error', async (t) => {
  const path = join(await mkdtemp(join(tmpdir(), 'handoff-audit-')), 'workflow.sqlite');
  const store = new WorkflowStore(path);
  const fault = new DatabaseSync(path);
  t.after(() => { fault.close(); store.close(); });
  const example = await loadHarborDemo();
  const original = store.storePacket(await extractContextPacket(example), example, 'Harbor Home demo').active!.id;
  fault.exec("CREATE TRIGGER reject_new_source BEFORE INSERT ON source_files BEGIN SELECT RAISE(ABORT, 'controlled failure'); END");
  const url = await localServer(t, createWorkspaceServer({ store, example }));
  const response = await fetch(`${url}/api/upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packetUpload('other.txt')) });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'The workspace could not load or save this change. Try again.' });
  assert.equal(store.workspace().active?.id, original);
  assert.equal(store.workspace().packets.length, 1);
  assert.equal(fault.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
});
