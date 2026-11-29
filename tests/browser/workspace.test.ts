import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import type { TestContext } from 'node:test';
import { chromium } from 'playwright';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { loadSmokePackets, renderSyntheticPdf } from '../../scripts/synthetic-packets.ts';
import { loadHarborDemo } from '../../scripts/harbor-demo.ts';
import { applicationExtractor } from '../../src/application-extractor.ts';
import type { Extractor } from '../../src/contracts.ts';
import { DemoSessions } from '../../src/demo-sessions.ts';
import { extractContextPacket } from '../../src/research-v3/pipeline.ts';
import { createWorkspaceServer } from '../../src/workspace-server.ts';
import { WorkflowStore } from '../../src/workflow.ts';

const evidencePacket = [
  { name: 'north-discharge.pdf', mimeType: 'application/pdf', buffer: Buffer.from(renderSyntheticPdf([
    'Synthetic discharge packet', 'Visit R-51. Attend your North Clinic follow-up on November 27, 2026.',
    'Print a copy of the visit summary for your records.',
  ])) },
  { name: 'clinic-note.txt', mimeType: 'text/plain', buffer: Buffer.from([
    'Synthetic clinic scheduling note', 'Visit R-51. Attend your North Clinic follow-up on November 29, 2026.',
    'Print a copy of the visit summary for your records.',
  ].join('\n')) },
];
const shots = new URL('../../artifacts/local/serlen-qa/', import.meta.url);
let browser: Browser;
const [sample] = await loadSmokePackets();
const harbor = await loadHarborDemo();
const harborFiles = harbor.map(({ filename, bytes }) => ({ name: filename, mimeType: filename.endsWith('.pdf') ? 'application/pdf' : 'text/plain', buffer: bytes }));
const gallery = new URL('m6-gallery/', shots);
const auditGallery = new URL('m7-gallery/', shots);

before(async () => {
  await mkdir(gallery, { recursive: true });
  await mkdir(auditGallery, { recursive: true });
  browser = await chromium.launch({ channel: process.env.CARERELAY_BROWSER_CHANNEL || 'chrome', headless: true });
});
after(async () => { await browser?.close(); });

async function openWorkspace(t: TestContext, options: BrowserContextOptions, model?: Extractor, timeoutMs?: number, engine: 'default' | 'm5' | 'v2' = 'm5') {
  const store = new WorkflowStore(':memory:');
  const server = createWorkspaceServer({ store, model, example: engine === 'default' ? harbor : sample!.documents, timeoutMs,
    engine: engine === 'default' ? undefined : engine, exampleLabel: engine === 'default' ? 'Harbor Home demo' : 'North Clinic sample' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const context = await browser.newContext(options);
  t.after(async () => {
    await context.close();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    store.close();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(url);
  await page.getByRole('heading', { name: 'Open a discharge packet' }).waitFor();
  return { page, url };
}

async function stageUpload(page: Page, files = evidencePacket) {
  await page.getByLabel('Discharge documents').setInputFiles(files);
  await page.getByRole('checkbox', { name: /documents contain only synthetic/ }).check();
}

async function upload(page: Page, files = evidencePacket) {
  await stageUpload(page, files);
  await page.getByRole('button', { name: 'Analyze packet' }).click({ noWaitAfter: true });
}

function task(page: Page, name: RegExp, detail?: string) {
  const matching = page.locator('.task-card').filter({ has: page.getByRole('heading', { name }) });
  return detail ? matching.filter({ hasText: detail }) : matching;
}

async function capture(page: Page, name: string, directory = gallery) {
  await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
  await page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, directory)), animations: 'disabled', fullPage: true });
}

test('default v3 reviews a real PDF and TXT across sources and enforces approval and handoff', { timeout: 45000 }, async (t) => {
  const { page, url } = await openWorkspace(t, { viewport: { width: 1440, height: 980 }, reducedMotion: 'reduce' }, undefined, undefined, 'default');
  await stageUpload(page, harborFiles);
  assert.equal(await page.locator('#selected-files li').count(), 2);
  await page.getByRole('button', { name: 'Analyze packet' }).click();
  await page.getByRole('heading', { name: 'Task review', exact: true }).waitFor();
  assert.match(await page.locator('#source-count').innerText(), /v3 packet verification/);
  assert.match(await page.locator('.workspace-note').innerText(), /requires human approval/);
  const conflict = task(page, /^Submit green travel form/);
  const lobby = conflict.locator('.conflict-alternatives li').filter({ hasText: 'Lobby Office' });
  const east = conflict.locator('.conflict-alternatives li').filter({ hasText: 'East Lobby' });
  const pending = task(page, /^Pick up loaner transfer board/);
  const ready = task(page, /Beacon Annex follow-up/);
  const state = await (await page.request.get(`${url}/api/workspace`)).json();
  assert.equal(state.active.tasks.find((row: { kind: string }) => row.kind === 'attend').time, '09:40');
  const request = (id: string | null, action: string) => page.request.post(`${url}/api/packets/${state.active.id}/tasks/${id}`,
    { data: action === 'assign' ? { action, caregiver: 'Avery Chen' } : { action } });
  assert.equal(await conflict.count(), 1);
  assert.equal(await conflict.getByRole('button', { name: /Compare evidence/ }).count(), 1);
  assert.match(await lobby.innerText(), /Harbor Home instructions/);
  assert.match(await east.innerText(), /Harbor Home desk updates/);
  const lobbyId = await lobby.getAttribute('data-task');
  const eastId = await east.getAttribute('data-task');
  assert(lobbyId && eastId && lobbyId !== eastId);
  assert.equal(await page.locator('#summary .needs_clarification strong').innerText(), '2');
  for (const id of [lobbyId, eastId]) {
    assert.equal((await request(id, 'approve')).status(), 409);
    assert.equal((await request(id, 'assign')).status(), 409);
  }
  assert.equal((await request(await pending.getAttribute('data-task'), 'assign')).status(), 409);
  assert.equal((await request(await ready.getAttribute('data-task'), 'assign')).status(), 409);
  const original = await page.request.get(`${url}/api/packets/${state.active.id}/sources/document-1`);
  assert.equal(original.headers()['content-type'], 'application/pdf');
  assert.deepEqual(await original.body(), harbor[0]!.bytes);
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await ready.getByRole('button', { name: /View evidence/ }).click();
  assert((await page.locator('mark').allTextContents()).some((quote) => quote.includes('Reporting time: 09:40.')));
  await capture(page, '03-source-review');
  await page.getByRole('button', { name: 'Clarify', exact: true }).click();
  await conflict.getByRole('button', { name: /Compare evidence/ }).click();
  const quotes = await page.locator('mark').allTextContents();
  assert(quotes.some((quote) => quote.includes('to Lobby Office')) && quotes.some((quote) => quote.includes('to East Lobby')));
  await capture(page, '04-conflict-and-clarification');
  await lobby.getByText('Record clarification', { exact: true }).click();
  assert(await lobby.locator('.clarification-form').evaluate((form) => form.scrollWidth <= form.clientWidth));
  await lobby.getByText('Record clarification', { exact: true }).click();
  await east.getByText('Record clarification', { exact: true }).click();
  await east.getByLabel('Fictional care team contact').fill('Fictional Harbor scheduling desk');
  await east.getByLabel('What the care team said').fill('The desk will confirm which destination applies.');
  await east.getByRole('button', { name: 'Save clarification' }).click();
  await page.locator('#notice').filter({ hasText: /Clarification saved/ }).waitFor();
  const clarified = await (await page.request.get(`${url}/api/workspace`)).json();
  const heldTasks = [lobbyId, eastId].map((id) => clarified.active.tasks.find((row: { id: string }) => row.id === id));
  assert.deepEqual(heldTasks.map((row) => row.workflowStatus), ['needs_clarification', 'needs_clarification']);
  assert.deepEqual(heldTasks.map((row) => row.clarifications.length), [0, 1]);
  assert.deepEqual(clarified.active.decisions, state.active.decisions);
  assert.deepEqual(clarified.active.contextDecisions, state.active.contextDecisions);
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await ready.getByRole('button', { name: /View evidence/ }).click();
  assert((await page.locator('mark').allTextContents()).some((quote) => quote.includes('Reporting time: 09:40.')));
  await ready.getByRole('button', { name: 'Approve task' }).click();
  await page.locator('#notice').filter({ hasText: /Task approved/ }).waitFor();
  await page.getByRole('link', { name: 'Handoff', exact: true }).click();
  await ready.getByLabel('Fictional caregiver').selectOption('Avery Chen');
  await ready.getByRole('button', { name: 'Assign task' }).click();
  await ready.locator('.reviewer-check').filter({ hasText: 'Assigned to Avery Chen' }).waitFor();
  await ready.getByText('Review history').click();
  await capture(page, '05-approved-handoff');
  await ready.getByRole('button', { name: 'Mark completed' }).click();
  await page.locator('#notice').filter({ hasText: /Task marked completed/ }).waitFor();
  await page.reload();
  await ready.locator('.pill.completed').waitFor();
  await ready.getByText('Review history').click();
  assert.equal(await ready.locator('.history-list li').count(), 3);

  await page.getByRole('button', { name: 'New packet' }).click();
  await upload(page, [
    { name: 'visit-51.txt', mimeType: 'text/plain', buffer: Buffer.from('Reference TR-51. Submit the mileage form to Juniper Desk.') },
    { name: 'visit-52.txt', mimeType: 'text/plain', buffer: Buffer.from('Reference TR-52. Submit the mileage form to Map Room Desk.') },
  ]);
  const mileage = task(page, /^Submit mileage form/);
  await mileage.filter({ hasText: 'Juniper Desk' }).waitFor();
  assert.equal(await mileage.count(), 2);
  assert.equal(await mileage.getByRole('button', { name: 'Approve task' }).count(), 2);
});

test('default v3 shows the pending-clearance trace in the mobile layout', { timeout: 30000 }, async (t) => {
  const { page } = await openWorkspace(t, { viewport: { width: 420, height: 1000 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }, undefined, undefined, 'default');
  await page.getByRole('button', { name: 'Open sample packet' }).click();
  await page.getByRole('heading', { name: 'Task review', exact: true }).waitFor();
  const pending = task(page, /^Pick up loaner transfer board/);
  const compare = pending.getByRole('button', { name: /Compare evidence/ });
  await compare.click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'evidence-region');
  const clearance = page.locator('mark').filter({ hasText: 'Clearance status: pending.' });
  assert(await clearance.evaluate((quote) => { const rect = quote.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; }));
  const back = page.getByRole('button', { name: 'Back to task' });
  assert(await back.evaluate((button) => { const rect = button.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; }));
  assert.equal(await pending.getByRole('button', { name: 'Approve task' }).count(), 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture(page, '06-mobile-review');
  await clearance.scrollIntoViewIfNeeded();
  await back.click();
  assert(await pending.getByRole('heading').evaluate((heading) => heading === document.activeElement));
  await page.setViewportSize({ width: 350, height: 850 });
  await compare.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'evidence-region');
  assert(await clearance.evaluate((quote) => { const rect = quote.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; }));
  await back.press('Enter');
  assert(await pending.getByRole('heading').evaluate((heading) => heading === document.activeElement));
  await pending.getByText('Record clarification', { exact: true }).click();
  assert(await pending.locator('.clarification-form').evaluate((form) => form.scrollWidth <= form.clientWidth));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('experimental v2 highlights the source time and preserves clarification and complete caregiver handoff', { timeout: 30000 }, async (t) => {
  const { page, url } = await openWorkspace(t, { viewport: { width: 1200, height: 920 } }, undefined, undefined, 'v2');
  await upload(page, [{ name: 'appointment-card.txt', mimeType: 'text/plain', buffer: Buffer.from([
    'Household appointment card', 'Visit W-22. Attend the Grey Tower appointment on May 10, 2027.', 'Location: Hall A.', 'Time: 09:15.',
    'Visit W-24. Attend the River Tower appointment on May 12, 2027.', 'Location: Hall C.', 'Time: pending confirmation.',
  ].join('\n')) }]);
  await page.getByRole('heading', { name: 'Task review', exact: true }).waitFor();
  assert.match(await page.locator('#source-count').innerText(), /Experimental v2/);
  const ready = task(page, /Grey Tower/);
  const blocked = task(page, /River Tower/);
  const state = await (await page.request.get(`${url}/api/workspace`)).json();
  assert.equal(state.active.tasks.find((entry: { visitId: string }) => entry.visitId === 'W-22')?.time, '09:15');
  assert.equal(await blocked.getByRole('button', { name: 'Approve task' }).count(), 0);
  const request = (id: string | null, action: string) => page.request.post(`${url}/api/packets/${state.active.id}/tasks/${id}`,
    { data: action === 'assign' ? { action, caregiver: 'Avery Chen' } : { action } });
  assert.equal((await request(await blocked.getAttribute('data-task'), 'approve')).status(), 409);
  assert.equal((await request(await blocked.getAttribute('data-task'), 'assign')).status(), 409);
  assert.equal((await request(await ready.getAttribute('data-task'), 'assign')).status(), 409);
  await ready.getByRole('button', { name: /View evidence/ }).click();
  assert((await page.locator('mark').allTextContents()).some((text) => text.includes('09:15')));
  await blocked.getByText('Record clarification', { exact: true }).click();
  await blocked.getByLabel('Fictional care team contact').fill('Fictional scheduling desk');
  await blocked.getByLabel('What the care team said').fill('The desk will confirm the time.');
  await blocked.getByRole('button', { name: 'Save clarification' }).click();
  await page.locator('#notice').filter({ hasText: /Clarification saved/ }).waitFor();
  await ready.getByRole('button', { name: 'Approve task' }).click();
  await page.locator('#notice').filter({ hasText: /Task approved/ }).waitFor();
  await page.getByRole('link', { name: 'Handoff', exact: true }).click();
  await ready.getByLabel('Fictional caregiver').selectOption('Avery Chen');
  await ready.getByRole('button', { name: 'Assign task' }).click();
  await ready.getByRole('button', { name: 'Mark completed' }).click();
  await page.reload();
  await ready.getByText('Completed', { exact: true }).waitFor();
});

test('desktop uploads real PDFs and text, blocks conflicts, and persists approve, assign, complete, and history', { timeout: 75_000 }, async (t) => {
  const { page, url } = await openWorkspace(t, { viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
  await upload(page);
  await page.getByRole('heading', { name: 'Task review', exact: true }).waitFor();
  const first = task(page, /North Clinic follow-up/, 'Nov 27, 2026');
  const ready = task(page, /Print visit summary/);
  assert.equal(await ready.count(), 1);
  assert.equal(await first.getByRole('button', { name: 'Approve task' }).count(), 0);
  const state = await (await page.request.get(`${url}/api/workspace`)).json();
  assert.equal(state.active.model, 'indexed-logistics-rules-v2');
  assert.match(await page.locator('#source-count').innerText(), /Rules \+ verification/);
  const blockedId = await first.getAttribute('data-task');
  const readyId = await ready.getAttribute('data-task');
  const blockedRoute = `${url}/api/packets/${state.active.id}/tasks/${blockedId}`;
  const readyRoute = `${url}/api/packets/${state.active.id}/tasks/${readyId}`;
  assert.equal((await page.request.post(blockedRoute, { data: { action: 'approve' } })).status(), 409);
  assert.equal((await page.request.post(blockedRoute, { data: { action: 'assign', caregiver: 'Avery Chen' } })).status(), 409);
  assert.equal((await page.request.post(blockedRoute, { data: { action: 'dismiss' } })).status(), 400);
  assert.equal((await page.request.post(readyRoute, { data: { action: 'assign', caregiver: 'Avery Chen' } })).status(), 409);

  await first.getByRole('button', { name: /Compare evidence/ }).click();
  await page.getByRole('heading', { name: 'Original sources' }).waitFor();
  assert.deepEqual((await page.locator('mark').allTextContents()).map((text) => text.match(/November \d{2}/)?.[0]), ['November 27', 'November 29']);
  const layout = await page.locator('.workspace').evaluate((workspace) => {
    const source = workspace.querySelector('.source')!.getBoundingClientRect();
    const review = workspace.querySelector('.review')!.getBoundingClientRect();
    return { sourceX: source.left, reviewX: review.left };
  });
  assert(layout.sourceX < layout.reviewX, 'original documents are on the left on desktop');
  await page.screenshot({ path: fileURLToPath(new URL('workspace-desktop.png', shots)), fullPage: true });
  const attachment = await page.request.get(`${url}/api/packets/${state.active.id}/sources/document-1`);
  assert.equal(attachment.status(), 200);
  assert.deepEqual(await attachment.body(), evidencePacket[0]!.buffer);

  await first.getByText('Record clarification', { exact: true }).click();
  await first.getByLabel('Fictional care team contact').fill('Morgan at the fictional clinic');
  await first.getByLabel('What the care team said').fill('The scheduling team will confirm the date.');
  await first.getByRole('button', { name: 'Save clarification' }).click();
  await page.locator('#notice').filter({ hasText: /Clarification saved/ }).waitFor();
  await first.getByText('Record clarification', { exact: true }).click();
  await first.getByRole('button', { name: 'Verify provenance' }).click();
  await page.locator('#notice').filter({ hasText: /Provenance reviewed/ }).waitFor();
  assert.equal((await page.request.post(blockedRoute, { data: { action: 'approve' } })).status(), 409);

  await ready.getByRole('button', { name: 'Approve task' }).click();
  await page.locator('#notice').filter({ hasText: /Task approved/ }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'notice-handoff');
  await page.getByRole('link', { name: 'Open Handoff', exact: true }).press('Enter');
  await page.getByRole('heading', { name: 'Caregiver handoff' }).waitFor();
  await ready.getByLabel('Fictional caregiver').selectOption('Avery Chen');
  await ready.getByRole('button', { name: 'Assign task' }).click();
  await ready.locator('.reviewer-check').filter({ hasText: 'Assigned to Avery Chen' }).waitFor();
  await page.reload();
  await ready.locator('.reviewer-check').filter({ hasText: 'Assigned to Avery Chen' }).waitFor();
  await ready.getByRole('button', { name: 'Mark completed' }).click();
  await ready.getByText('Completed', { exact: true }).waitFor();
  await page.reload();
  await ready.getByText('Completed', { exact: true }).waitFor();
  await ready.getByText('Review history').click();
  assert.deepEqual(await ready.locator('.history-list li span').allTextContents(), ['Approved by demo coordinator', 'Assigned to Avery Chen', 'Marked completed']);
  await ready.getByRole('button', { name: /View evidence/ }).click();
  assert((await page.locator('mark').allTextContents()).some((text) => text.includes('visit summary')));
  await page.screenshot({ path: fileURLToPath(new URL('workspace-handoff.png', shots)), fullPage: true });
  await page.getByRole('link', { name: 'Review', exact: true }).click();
  await first.getByText('Record clarification', { exact: true }).click();
  await first.getByText('Provenance checked', { exact: true }).waitFor();

  await page.getByRole('button', { name: 'New packet' }).click();
  await upload(page, [{ name: 'other.txt', mimeType: 'text/plain', buffer: Buffer.from('Print the transport permit.') }]);
  await task(page, /Print transport permit/).waitFor();
  await page.getByLabel('Open packet', { exact: true }).selectOption(state.active.id);
  await first.waitFor();
  await page.getByRole('link', { name: 'Handoff', exact: true }).click();
  await ready.getByText('Completed', { exact: true }).waitFor();
});

test('mobile stacks review and original evidence, supports keyboard selection, and reloads assigned work', { timeout: 30_000 }, async (t) => {
  const { page } = await openWorkspace(t, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.getByRole('button', { name: 'Open sample packet' }).click();
  await page.getByRole('heading', { name: 'Task review', exact: true }).waitFor();
  const measurements = await page.locator('.workspace').evaluate((workspace) => {
    const source = workspace.querySelector('.source')!.getBoundingClientRect();
    const review = workspace.querySelector('.review')!.getBoundingClientRect();
    return { sourceTop: source.top, reviewBottom: review.bottom, scrollWidth: document.documentElement.scrollWidth, innerWidth };
  });
  assert(measurements.sourceTop > measurements.reviewBottom);
  assert(measurements.scrollWidth <= measurements.innerWidth);
  await page.screenshot({ path: fileURLToPath(new URL('workspace-mobile.png', shots)), fullPage: true });
  const first = task(page, /North Clinic follow-up/, 'Nov 27, 2026');
  await first.getByRole('button', { name: /Compare evidence/ }).press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'evidence-region');
  assert.equal(await page.locator('mark').count(), 2);
  const ready = task(page, /Print visit summary/);
  await ready.getByRole('button', { name: 'Approve task' }).click();
  await page.locator('#notice').filter({ hasText: /Task approved/ }).waitFor();
  await page.getByRole('link', { name: 'Handoff', exact: true }).click();
  await ready.getByLabel('Fictional caregiver').selectOption('Jamie Rivera');
  await ready.getByRole('button', { name: 'Assign task' }).click();
  await ready.locator('.reviewer-check').filter({ hasText: 'Assigned to Jamie Rivera' }).waitFor();
  await page.reload();
  await ready.locator('.reviewer-check').filter({ hasText: 'Assigned to Jamie Rivera' }).waitFor();
});

test('invalid PDF upload leaves the previous packet and its original evidence intact', { timeout: 20_000 }, async (t) => {
  const { page, url } = await openWorkspace(t, { viewport: { width: 1024, height: 800 } });
  await page.getByRole('button', { name: 'Open sample packet' }).click();
  await page.getByRole('heading', { name: 'Task review', exact: true }).waitFor();
  const original = await (await page.request.get(`${url}/api/workspace`)).json();
  await page.getByRole('button', { name: 'New packet' }).click();
  await upload(page, [{ name: 'truncated.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nnot a document') }]);
  await page.locator('#notice').filter({ hasText: /packet could not be read/ }).waitFor();
  const active = await (await page.request.get(`${url}/api/workspace`)).json();
  assert.equal(active.active.id, original.active.id);
  assert.equal(active.packets.length, 1);
  await page.reload();
  await task(page, /North Clinic follow-up/, 'Nov 27, 2026').waitFor();
});

test('the real upload flow surfaces model failure and timeout, then accepts a retry', { timeout: 25_000 }, async (t) => {
  let attempts = 0;
  const model: Extractor = { name: 'controlled-test', async predict(documents, signal) {
    attempts += 1;
    if (attempts === 1) throw new Error('Controlled extraction failure');
    if (attempts === 2) return new Promise((resolve) => signal.addEventListener('abort', () => resolve([]), { once: true }));
    return applicationExtractor.predict(documents, signal);
  } };
  const { page, url } = await openWorkspace(t, { viewport: { width: 1100, height: 740 } }, model, 70);
  const uploadFile = [{ name: 'paperwork.txt', mimeType: 'text/plain', buffer: Buffer.from('Print the intake form.') }];
  await upload(page, uploadFile);
  await page.locator('#notice').filter({ hasText: /Analysis could not finish/ }).waitFor();
  await page.getByRole('button', { name: 'Analyze packet' }).click();
  await page.locator('#notice').filter({ hasText: /Analysis timed out/ }).waitFor();
  assert.equal((await (await page.request.get(`${url}/api/workspace`)).json()).active, null);
  await page.getByRole('button', { name: 'Analyze packet' }).click();
  await task(page, /Print intake form/).getByRole('button', { name: 'Approve task' }).waitFor();
});

test('local intake recovers from connectivity errors and unused or invalid selections', { timeout: 45_000 }, async (t) => {
  const { page, url } = await openWorkspace(t, { viewport: { width: 320, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, undefined, undefined, 'default');
  await page.route('**/api/workspace', (route) => route.abort(), { times: 1 });
  await page.reload();
  await page.getByText(/Could not reach the workspace/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Choose files' }).isVisible(), false);
  await page.getByRole('button', { name: 'Retry workspace' }).click();
  const picker = page.getByLabel('Discharge documents');
  const consent = page.getByRole('checkbox', { name: /documents contain only synthetic/ });
  const analyze = page.getByRole('button', { name: 'Analyze packet' });
  await page.getByRole('heading', { name: 'Open a discharge packet' }).waitFor();
  assert.equal(await analyze.isDisabled(), true);
  const text = (name: string, content: string | Buffer) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) });
  await stageUpload(page, [text('valid.txt', 'Print the fictional form.')]);
  assert.equal(await analyze.isEnabled(), true);
  for (const file of [text('empty.txt', ''), text('notes.csv', 'fictional'), text('oversized.txt', Buffer.alloc(2 * 1024 * 1024 + 1))]) {
    await picker.setInputFiles(file);
    await page.locator('#notice.error').waitFor();
    assert.equal(await page.locator('#selected-files li').count(), 0);
    assert.equal(await consent.isChecked(), false);
    assert.equal(await analyze.isDisabled(), true);
  }
  assert.equal((await (await page.request.get(`${url}/api/workspace`)).json()).active, null);
  const copies = [text('one.txt', 'Print the fictional form.'), text('two.txt', 'Print the fictional form.')];
  await upload(page, copies);
  await page.locator('#notice.error').filter({ hasText: 'two copies of the same document' }).waitFor();
  assert.equal((await (await page.request.get(`${url}/api/workspace`)).json()).active, null);

  const unusual = '<em>Plain fictional annotation</em> ' + 'longsource'.repeat(215);
  const filename = `Household résumé ${'source'.repeat(14)}.txt`;
  await upload(page, [text(filename, unusual)]);
  await page.getByText('No supported tasks found').waitFor();
  assert.equal(await page.locator('#documents em').count(), 0);
  assert.equal(await page.locator('.document-line > span').last().textContent(), unusual);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const first = await (await page.request.get(`${url}/api/workspace`)).json();
  await page.getByRole('button', { name: 'New packet' }).click();
  await upload(page, [text(filename, unusual)]);
  await page.getByText('No supported tasks found').waitFor();
  await analyze.waitFor({ state: 'hidden' });
  const repeated = await (await page.request.get(`${url}/api/workspace`)).json();
  assert.equal(repeated.active.id, first.active.id);
  assert.equal(repeated.packets.length, 1);

  await page.getByRole('button', { name: 'New packet' }).click();
  await upload(page, [text('form.txt', 'Submit the green travel form to Lobby Office.'), text('followup.txt', 'Submit the green travel form to East Lobby.')]);
  await task(page, /Submit green travel form/).first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'Approve task' }).count(), 0);
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.getByText('No tasks are ready for review').waitFor();
});

test('sample-only browser demo completes real handoff without sharing work between contexts', { timeout: 45_000 }, async (t) => {
  const demo = new DemoSessions(null, harbor, await extractContextPacket(harbor));
  const server = createWorkspaceServer({ demo, example: harbor });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 980 }, reducedMotion: 'reduce' });
  const mobile = await browser.newContext({ viewport: { width: 320, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  t.after(async () => {
    await Promise.all([desktop.close(), mobile.close()]);
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  const first = await desktop.newPage();
  const other = await mobile.newPage();
  await Promise.all([first.goto(url), other.goto(url)]);
  await first.getByText(/This demo uses the bundled fictional packet/).waitFor();
  assert.equal(await first.getByRole('button', { name: 'Choose files' }).isVisible(), false);
  await capture(first, '01-bundled-demo-intake', auditGallery);
  await first.getByRole('button', { name: 'Open sample packet' }).click();
  const ready = task(first, /Beacon Annex follow-up/);
  await ready.getByRole('button', { name: 'Approve task' }).waitFor();
  assert.equal(await first.getByText('Record clarification', { exact: true }).count(), 0);
  await task(first, /Submit green travel form/).getByRole('button', { name: /Compare evidence/ }).click();
  await capture(first, '02-source-linked-conflict', auditGallery);
  await ready.getByRole('button', { name: 'Approve task' }).dblclick();
  await first.getByRole('link', { name: 'Handoff', exact: true }).click();
  await ready.getByLabel('Fictional caregiver').selectOption('Avery Chen');
  await ready.getByRole('button', { name: 'Assign task' }).click();
  await ready.getByRole('button', { name: 'Mark completed' }).click();
  await ready.locator('.pill.completed').waitFor();
  await first.reload();
  await ready.locator('.pill.completed').waitFor();
  await ready.getByText('Review history').click();
  assert.equal(await ready.locator('.history-list li').count(), 3);
  await capture(first, '03-completed-handoff', auditGallery);

  await other.getByRole('button', { name: 'Open sample packet' }).press('Enter');
  await task(other, /Beacon Annex follow-up/).getByRole('button', { name: 'Approve task' }).waitFor();
  const pending = task(other, /^Pick up loaner transfer board/);
  await pending.getByRole('button', { name: /Compare evidence/ }).press('Enter');
  assert.equal(await other.evaluate(() => document.activeElement?.id), 'evidence-region');
  assert(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture(other, '04-narrow-mobile-evidence', auditGallery);
  await other.getByRole('button', { name: 'Back to task' }).press('Enter');
  assert.match(await other.evaluate(() => document.activeElement?.textContent ?? ''), /transfer board/);
});
