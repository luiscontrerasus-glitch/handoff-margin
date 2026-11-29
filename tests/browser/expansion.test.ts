import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import type { TestContext } from 'node:test';
import { chromium } from 'playwright';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { fileURLToPath } from 'node:url';
import { loadHarborDemo } from '../../scripts/harbor-demo.ts';
import { DemoSessions } from '../../src/demo-sessions.ts';
import { extractContextPacket } from '../../src/research-v3/pipeline.ts';
import { createWorkspaceServer } from '../../src/workspace-server.ts';

const gallery = new URL('../../artifacts/local/serlen-gallery/', import.meta.url);
const harbor = await loadHarborDemo();
let browser: Browser;
const desktop = { viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' } satisfies BrowserContextOptions;

before(async () => {
  await mkdir(gallery, { recursive: true });
  browser = await chromium.launch({ channel: process.env.CARERELAY_BROWSER_CHANNEL || 'chrome', headless: true });
});
after(async () => { await browser?.close(); });

async function setup(t: TestContext, options: BrowserContextOptions = desktop) {
  const demo = new DemoSessions(null, harbor, await extractContextPacket(harbor));
  const server = createWorkspaceServer({ demo, example: harbor });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const context = await browser.newContext(options);
  t.after(async () => {
    await context.close();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  t.after(() => assert.deepEqual(errors, []));
  const url = `http://127.0.0.1:${address.port}`;
  await page.goto(url);
  await page.getByText('Sessions last 30 minutes.', { exact: false }).waitFor();
  return { page, context, url };
}

const nav = (page: Page, label: string) => page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: label, exact: true });
const task = (page: Page, title: RegExp) => page.locator('.task-card').filter({ has: page.getByRole('heading', { name: title }) });

async function capture(page: Page, name: string, selector?: string) {
  await page.evaluate(async () => { await document.fonts.ready; });
  const path = fileURLToPath(new URL(`${name}.png`, gallery));
  if (selector) await page.locator(selector).screenshot({ path, animations: 'disabled' });
  else {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path, animations: 'disabled', fullPage: true });
  }
}

test('desktop scenario library switches real packets and playground recomputes without changing packet state', { timeout: 30_000 }, async (t) => {
  const { page, url } = await setup(t);
  await capture(page, '01-home');
  await nav(page, 'Explore').click();
  const scenario = page.getByRole('button', { name: 'Open Alder Annex packet' });
  await scenario.waitFor();
  assert.equal(await page.locator('#scenario-list article').count(), 6);
  await page.screenshot({ path: fileURLToPath(new URL('02-scenario-library.png', gallery)), animations: 'disabled' });
  await scenario.click();
  await task(page, /Alder Annex appointment/).getByRole('button', { name: /Compare evidence/ }).waitFor();
  const first = await (await page.request.get(`${url}/api/workspace`)).json();
  await nav(page, 'Explore').click();
  await page.getByRole('link', { name: 'Playground', exact: true }).click();
  await page.getByLabel('Experiment', { exact: true }).selectOption('correction');
  await page.locator('.modified .superseded').waitFor();
  assert.match(await page.locator('.modified').innerText(), /Atrium Office/);
  await page.locator('.modified .lab-citations summary').last().click();
  await page.locator('.modified .lab-citations[open] blockquote').filter({ hasText: 'Destination changes' }).first().waitFor();
  await capture(page, '03-verification-playground', '#playground');
  await page.getByLabel('Change', { exact: true }).selectOption('uncertain');
  await page.locator('.modified .needs_clarification').waitFor();
  await page.getByLabel('Experiment', { exact: true }).selectOption('actor');
  await page.locator('.modified .ready_for_review').waitFor();
  assert.match(await page.locator('#playground-notice').innerText(), /staff-only instruction should be excluded/);
  await capture(page, '12-playground-known-failure', '#playground');
  const afterPlay = await (await page.request.get(`${url}/api/workspace`)).json();
  assert.deepEqual(afterPlay.active, first.active);
  await page.getByRole('link', { name: 'Scenario library', exact: true }).click();
  await page.getByRole('button', { name: 'Open Redwood Equipment packet' }).click();
  await task(page, /Pick up folding ramp/).getByRole('button', { name: /Compare evidence/ }).waitFor();
  await page.getByLabel('Open packet', { exact: true }).selectOption(first.active.id);
  await task(page, /Alder Annex appointment/).getByRole('button', { name: /Compare evidence/ }).waitFor();
  assert.equal(await page.getByLabel('Open packet', { exact: true }).locator('option').count(), 2);
});

test('mobile keyboard navigation exposes exact clarification evidence and archived cases', { timeout: 30_000 }, async (t) => {
  const { page, context } = await setup(t, { ...desktop, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Open sample packet' }).press('Enter');
  const conflict = task(page, /Submit green travel form/);
  await conflict.getByRole('button', { name: /Compare evidence/ }).press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'evidence-region');
  assert.match(await page.locator('#documents mark').allTextContents().then((lines) => lines.join(' ')), /Lobby Office.*East Lobby/s);
  await page.getByRole('button', { name: 'Back to task', exact: true }).press('Enter');
  assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ''), /green travel form/);
  await page.getByRole('button', { name: 'Clarification center' }).press('Enter');
  const show = page.getByRole('button', { name: /View source passages.*destination/ }).first();
  await show.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'evidence-region');
  await page.getByRole('button', { name: 'Back to question', exact: true }).press('Enter');
  assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /View source passages/);
  await page.getByRole('button', { name: 'Copy questions' }).press('Enter');
  await page.getByText('Questions copied.', { exact: true }).waitFor();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(text, /East Lobby/);
  assert.match(text, /Awaiting care team clarification/);
  await capture(page, '10-mobile-clarifications');
  await nav(page, 'Research Lab').press('Enter');
  const cohort = page.getByLabel('Evaluation cohort');
  await cohort.waitFor();
  await cohort.selectOption('m5-held-out');
  assert.match(await page.locator('#research-table tbody').innerText(), /1\/35/);
  await page.getByLabel('Example', { exact: true }).selectOption('v3n-15');
  assert.match(await page.locator('#research-example').innerText(), /Excluded.*Ready for review.*facility staff/s);
  await page.getByText('Read the fictional source documents', { exact: true }).press('Enter');
  assert.match(await page.locator('#research-example .lab-lines').allTextContents().then((lines) => lines.join(' ')), /operator identification sheet/i);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
});

test('real caregiver handoff, chronology and printable PDF are permissioned and source-linked', { timeout: 35_000 }, async (t) => {
  const { page, url } = await setup(t);
  await page.getByRole('button', { name: 'Open sample packet' }).click();
  await task(page, /Beacon Annex follow-up/).getByRole('button', { name: /View evidence/ }).click();
  await capture(page, '04-source-linked-review');
  await task(page, /green travel form/i).getByRole('button', { name: /Compare evidence/ }).click();
  await capture(page, '05-grouped-conflict');
  await page.getByRole('button', { name: 'Clarification center' }).click();
  await page.getByRole('heading', { name: 'Questions for the care team' }).waitFor();
  await capture(page, '06-clarification-center');

  await nav(page, 'Explore').click();
  await page.getByRole('button', { name: 'Open Riverside Return packet' }).click();
  await task(page, /Riverside Annex appointment/).getByRole('button', { name: 'Approve task' }).click();
  await task(page, /Submit travel form/).getByRole('button', { name: 'Approve task' }).click();
  await nav(page, 'Handoff').click();
  const form = task(page, /Submit travel form/);
  await form.getByLabel('Fictional caregiver').selectOption('Avery Chen');
  await form.getByRole('button', { name: 'Assign task', exact: true }).click();
  await form.getByLabel('Change caregiver').selectOption('Morgan Brooks');
  await form.getByRole('button', { name: 'Reassign task', exact: true }).click();
  await page.getByLabel('Filter by caregiver').selectOption('Morgan Brooks');
  await form.getByText('Assigned to Morgan Brooks', { exact: true }).waitFor();
  assert.equal(await page.locator('#task-list article').count(), 1);
  await form.getByRole('button', { name: 'Mark completed' }).click();
  await page.locator('#caregiver-totals').getByText('0 open · 1 completed', { exact: true }).waitFor();
  assert.equal(await form.getByRole('button', { name: 'Reassign task' }).count(), 0);
  await page.getByLabel('Filter by caregiver').selectOption('all');
  await capture(page, '07-caregiver-handoff');
  await page.getByRole('button', { name: 'Timeline', exact: true }).click();
  const timeline = page.locator('#timeline-list');
  assert.match(await timeline.innerText(), /Due Nov 18, 2027.*Completed.*Morgan Brooks.*Nov 19, 2027 · 10:30 AM/s);
  assert.doesNotMatch(await timeline.innerText(), /Box Window|clearance/);
  await page.getByLabel('Group by').selectOption('caregiver');
  await timeline.getByRole('heading', { name: 'Morgan Brooks', exact: true }).waitFor();
  await timeline.getByRole('button', { name: /View evidence.*Cedar Desk/ }).click();
  assert.match(await page.locator('#documents mark').allTextContents().then((lines) => lines.join(' ')), /Deadline: November 18, 2027/);
  await page.getByRole('button', { name: 'Back to timeline' }).click();
  await page.getByLabel('Group by').selectOption('date');
  await capture(page, '08-care-timeline');

  const [print] = await Promise.all([
    page.waitForEvent('popup'), page.getByRole('link', { name: /Print full handoff/ }).click(),
  ]);
  await print.getByRole('heading', { name: 'Approved tasks' }).waitFor();
  assert.match(await print.locator('.approved').innerText(), /Morgan Brooks.*Due Nov 18, 2027.*Deadline: November 18, 2027/s);
  assert.doesNotMatch(await print.locator('.approved').innerText(), /reacher|receipt/i);
  assert.match(await print.locator('.unresolved').innerText(), /On hold.*clearance.*pending/is);
  await capture(print, '09-printable-handoff');
  const response = await print.request.get(print.url());
  assert.equal(response.headers()['cache-control'], 'no-store');
  const pdf = await print.pdf({ format: 'Letter', path: fileURLToPath(new URL('caregiver-handoff-sample.pdf', gallery)) });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  await page.reload();
  await page.getByText('Assigned to Morgan Brooks', { exact: true }).waitFor();
  await nav(page, 'Research Lab').click();
  await page.locator('#research-table tbody tr').first().waitFor();
  assert.match(await page.locator('#research-progression').innerText(), /28\/28.*1\/35.*13\/19.*16\/19/s);
  await capture(page, '11-research-lab');
  assert.match(page.url(), new RegExp(`${url}/#research$`));
});


test('a new mobile visitor can discover both labs and finish the sample handoff from visible controls', { timeout: 30_000 }, async (t) => {
  const { page } = await setup(t, { ...desktop, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let comparisons = 0;
  page.on('request', (request) => { if (request.url().endsWith('/api/playground')) comparisons += 1; });
  const playground = page.getByRole('link', { name: 'Try the playground' });
  const research = page.getByRole('link', { name: 'View benchmark results' });
  for (const entry of [playground, research]) {
    assert(await entry.evaluate((link) => link.getBoundingClientRect().bottom < innerHeight));
  }
  await capture(page, '13-mobile-home');
  await nav(page, 'Explore').press('Enter');
  await page.getByRole('button', { name: 'Open Harbor Home packet' }).waitFor();
  assert.equal(comparisons, 0);
  await page.getByRole('link', { name: 'Playground', exact: true }).press('Enter');
  await page.locator('.modified .needs_clarification').first().waitFor();
  assert.equal(comparisons, 1);
  await capture(page, '14-mobile-playground');
  await nav(page, 'Home').press('Enter');
  await research.press('Enter');
  await page.getByRole('heading', { name: 'The first held-out test' }).waitFor();
  assert.match(await page.locator('#research-progression').innerText(), /1\/35/);
  await nav(page, 'Handoff').press('Enter');
  await page.getByRole('heading', { name: 'Caregiver handoff', exact: true }).waitFor();
  await page.getByText('Open a fictional packet and approve a task to start a handoff.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Open sample packet', exact: true }).press('Enter');
  const approve = page.getByRole('button', { name: 'Approve task' }).first();
  await approve.waitFor();
  assert(await approve.evaluate((button) => button.getBoundingClientRect().bottom < innerHeight));
  await task(page, /Beacon Annex follow-up/).getByRole('button', { name: /View evidence/ }).press('Enter');
  await page.getByRole('button', { name: 'Back to task' }).press('Enter');
  await approve.press('Enter');
  const next = page.getByRole('link', { name: 'Open Handoff', exact: true });
  await next.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'notice-handoff');
  await next.press('Enter');
  await page.getByLabel('Fictional caregiver').selectOption('Avery Chen');
  await page.getByRole('button', { name: 'Assign task', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Mark completed' }).press('Enter');
  await page.getByText('Task marked completed.', { exact: true }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
