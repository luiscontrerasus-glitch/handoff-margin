import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { applicationExtractor } from './application-extractor.ts';
import type { DocumentInput, Extractor } from './contracts.ts';
import { extractPacket } from './pipeline.ts';
import { extractResearchPacket } from './research-v2/pipeline.ts';
import { extractContextPacket } from './research-v3/pipeline.ts';
import { caregivers, WorkflowError, WorkflowStore } from './workflow.ts';
import { createDemoExplore, experimentList, scenarioList } from './demo-explore.ts';
import { renderHandoff } from './handoff-print.ts';
import { projectCoordination } from './coordination.ts';
import type { DemoSessions } from './demo-sessions.ts';

const assets = new Map([
  ['/', ['web/index.html', 'text/html; charset=utf-8']],
  ['/review.css', ['web/review.css', 'text/css; charset=utf-8']],
  ['/handoff-print.css', ['web/handoff-print.css', 'text/css; charset=utf-8']],
  ['/handoff-print.js', ['web/handoff-print.js', 'text/javascript; charset=utf-8']],
  ['/coordination.js', ['web/coordination.js', 'text/javascript; charset=utf-8']],
  ['/explore.js', ['web/explore.js', 'text/javascript; charset=utf-8']],
  ['/research-data.json', ['web/research-data.json', 'application/json; charset=utf-8']],
  ['/review.js', ['web/review.js', 'text/javascript; charset=utf-8']],
  ['/fonts/dm-sans.woff2', ['web/fonts/dm-sans.woff2', 'font/woff2']],
  ['/fonts/instrument-serif.woff2', ['web/fonts/instrument-serif.woff2', 'font/woff2']],
  ['/fonts/inter.woff2', ['web/fonts/inter.woff2', 'font/woff2']],
  ['/fonts/manrope.woff2', ['web/fonts/manrope.woff2', 'font/woff2']],
  ['/design-review/', ['web/gallery/index.html', 'text/html; charset=utf-8']],
  ['/design-review/gallery.css', ['web/gallery/gallery.css', 'text/css; charset=utf-8']],
]);
const galleryScreens = [
  '01-home',
  '02-scenario-library',
  '03-verification-playground',
  '04-source-linked-review',
  '05-grouped-conflict',
  '06-clarification-center',
  '07-caregiver-handoff',
  '08-care-timeline',
  '09-printable-handoff',
  '10-mobile-clarifications',
  '11-research-lab',
  '12-playground-known-failure',
  '13-mobile-home',
  '14-mobile-playground',
  '15-local-two-file-upload',
  '16-pending-equipment',
  '17-human-approval',
  '18-completed-handoff',
  '19-mobile-evidence',
];
for (const screenshot of galleryScreens) {
  assets.set(`/design-review/${screenshot}.png`, [`web/gallery/${screenshot}.png`, 'image/png']);
}
for (const [legacy, current] of [
  ['01-desktop-home', '01-home'], ['02-desktop-upload', '15-local-two-file-upload'],
  ['03-source-review', '04-source-linked-review'], ['04-conflict-and-clarification', '05-grouped-conflict'],
  ['05-approved-handoff', '17-human-approval'], ['06-mobile-review', '19-mobile-evidence'],
]) {
  assets.set(`/design-review/${legacy}.png`, [`web/gallery/${current}.png`, 'image/png']);
}
const uploadLimit = 2 * 1024 * 1024;
const bodyLimit = 2 * Math.ceil(uploadLimit / 3) * 4 + 8192;
const maxName = 120;
const uploadSchema = z.strictObject({
  synthetic: z.literal(true),
  files: z.array(z.strictObject({ name: z.string().trim().min(1).max(maxName).regex(/^[^/\\\p{Cc}\p{Cs}]+\.(?:txt|pdf)$/iu), base64: z.string() })).min(1).max(2),
});

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value));
}

async function readJson(request: IncomingMessage, limit: number) {
  if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') throw new WorkflowError(415, 'Send a JSON request.');
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    throw new WorkflowError(413, 'The request is too large.');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > limit) {
      request.resume();
      throw new WorkflowError(413, 'The request is too large.');
    }
    chunks.push(bytes);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
  catch { throw new WorkflowError(400, 'The request could not be read.'); }
}

export function readSyntheticUpload(value: unknown): DocumentInput[] {
  const result = uploadSchema.safeParse(value);
  if (!result.success) throw new WorkflowError(400, 'Choose one or two synthetic PDF or TXT files and confirm they are fictional.');
  const files = result.data.files.map(({ name, base64 }) => {
    if (base64.length > Math.ceil(uploadLimit / 3) * 4) throw new WorkflowError(413, 'Each document must be 2 MiB or smaller.');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > uploadLimit) throw new WorkflowError(413, 'Each document must be 2 MiB or smaller.');
    if (!bytes.length || bytes.toString('base64') !== base64) throw new WorkflowError(422, 'The file contents could not be read.');
    return { filename: name, bytes };
  });
  if (files.length === 2 && files[0]!.bytes.equals(files[1]!.bytes)) throw new WorkflowError(422, 'This packet contains two copies of the same document. Choose one copy.');
  return files;
}

type WorkspaceOptions = ({ store: WorkflowStore; demo?: never } | { store?: never; demo: DemoSessions }) & {
  model?: Extractor;
  example: DocumentInput[];
  exampleLabel?: string;
  timeoutMs?: number;
  engine?: 'v3' | 'v2' | 'm5';
};

export function createWorkspaceServer({ store, demo, model, example, exampleLabel = 'Harbor Home demo', timeoutMs, engine = model ? 'm5' : 'v3' }: WorkspaceOptions) {
  const present = (state: ReturnType<WorkflowStore['workspace']>) => ({
    ...state,
    ...(demo ? { sampleOnly: true } : {}),
    coordination: state.active ? projectCoordination(state.active) : null,
  });
  let analyzing = false;
  const explore = createDemoExplore(example);
  const fallback = model ?? applicationExtractor;
  const localModel: Extractor = {
    name: fallback.name,
    async predict(documents, signal) {
      try { return await fallback.predict(documents, signal); }
      catch { throw new WorkflowError(502, 'Analysis could not finish. Try the packet again.'); }
    },
  };

  async function analyze(inputs: DocumentInput[], label: string, response: ServerResponse) {
    let audit: Awaited<ReturnType<typeof extractPacket>>;
    try {
      if (engine === 'v3') audit = await extractContextPacket(inputs);
      else if (engine === 'v2') audit = await extractResearchPacket(inputs);
      else audit = await extractPacket(inputs, localModel, timeoutMs);
    } catch (error) {
      if (error instanceof WorkflowError) throw error;
      if (error instanceof z.ZodError) throw new WorkflowError(502, 'Analysis returned unreadable results. Try the packet again.');
      if (error instanceof Error && error.message.includes('timed out')) throw new WorkflowError(504, 'Analysis timed out. Try the packet again.');
      throw new WorkflowError(422, 'The packet could not be read. Use a UTF-8 TXT file or a PDF with selectable text.');
    }
    // A disconnected analysis must not replace the packet the reviewer is using.
    if (!response.destroyed && store) json(response, 201, present(store.storePacket(audit, inputs, label)));
  }

  const server = createServer({ headersTimeout: 10_000, requestTimeout: 20_000, connectionsCheckingInterval: 1000, keepAliveTimeout: 5000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const host = request.headers.host ?? '';
      const allowedHost = demo?.origin ? host.toLowerCase() === demo.origin.host : /^(?:127\.0\.0\.1|localhost)(?::[0-9]+)?$/i.test(host);
      if (!allowedHost) throw new WorkflowError(403, 'Open the workspace at its configured address.');
      const origin = demo?.origin?.origin ?? `http://${host}`;
      const target = request.url ?? '/';
      if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) throw new WorkflowError(400, 'The request address is invalid.');
      const path = new URL(target, origin).pathname;
      const current = () => store ?? demo?.get(request.headers.cookie);
      const requireStore = () => {
        const resolved = current();
        if (!resolved) throw new WorkflowError(404, 'Open the sample packet to start or resume a demo.');
        return resolved;
      };
      if (request.method === 'GET') {
        if (path === '/design-review') { response.writeHead(308, { Location: '/design-review/' }).end(); return; }
        if (path === '/api/explore') { json(response, 200, { scenarios: scenarioList, experiments: experimentList }); return; }
        if (path === '/api/workspace') {
          const state = current()?.workspace() ?? { packets: [], caregivers, active: null };
          json(response, 200, present(state));
          return;
        }
        const handoff = /^\/api\/packets\/([0-9a-f-]+)\/handoff$/.exec(path)?.[1];
        if (handoff) {
          const packet = requireStore().workspace().active;
          if (!packet || packet.id !== handoff) throw new WorkflowError(404, 'Open this packet in your session before exporting its handoff.');
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(renderHandoff(packet));
          return;
        }
        const file = /^\/api\/packets\/([0-9a-f-]+)\/sources\/(document-[12])$/.exec(path);
        if (file?.[1] && file[2]) {
          const source = requireStore().original(file[1], file[2]);
          const filename = encodeURIComponent(source.filename).replaceAll("'", '%27');
          response.writeHead(200, { 'Content-Type': source.format === 'pdf' ? 'application/pdf' : 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${filename}` }).end(Buffer.from(source.bytes));
          return;
        }
        const asset = assets.get(path);
        if (asset?.[0] && asset[1]) {
          const body = await readFile(new URL(`../${asset[0]}`, import.meta.url));
          response.writeHead(200, { 'Content-Type': asset[1] }).end(body);
          return;
        }
      }
      if (request.method === 'POST') {
        if ((demo || request.headers.origin) && request.headers.origin !== origin) throw new WorkflowError(403, 'Open the workspace directly before making changes.');
        if (request.headers['sec-fetch-site'] === 'cross-site') throw new WorkflowError(403, 'Cross-site requests cannot change this workspace.');
        if (path === '/api/scenarios') {
          const selected = z.strictObject({ id: z.string().max(32) }).safeParse(await readJson(request, 512));
          if (!selected.success) throw new WorkflowError(400, 'Choose a fictional scenario from the library.');
          const sample = await explore.scenario(selected.data.id);
          if (response.destroyed) return;
          if (demo) {
            const session = demo.start(request.headers.cookie, sample);
            if (session.cookie) response.setHeader('Set-Cookie', session.cookie);
            json(response, 201, present(session.store.workspace()));
          } else if (store) json(response, 201, present(store.storePacket(sample.audit, sample.documents, sample.label)));
          return;
        }
        if (path === '/api/playground') {
          const input = z.strictObject({ experiment: z.string().max(32), option: z.string().max(32) }).safeParse(await readJson(request, 512));
          if (!input.success) throw new WorkflowError(400, 'Choose an available experiment and change.');
          const comparison = await explore.compare(input.data.experiment, input.data.option);
          if (!response.destroyed) json(response, 200, comparison);
          return;
        }
        if (path === '/api/upload' && demo) throw new WorkflowError(403, 'The public demo uses the bundled fictional packet only.');
        if (path === '/api/example' && demo) {
          z.strictObject({}).parse(await readJson(request, 1024));
          const sample = demo.get(request.headers.cookie) ? await explore.scenario('harbor') : undefined;
          if (response.destroyed) return;
          const session = demo.start(request.headers.cookie, sample);
          if (session.cookie) response.setHeader('Set-Cookie', session.cookie);
          json(response, 201, present(session.store.workspace()));
          return;
        }
        if (path === '/api/upload' || path === '/api/example') {
          if (analyzing) throw new WorkflowError(409, 'A packet is already being checked. Wait for it to finish, then try again.');
          analyzing = true;
          try {
            if (path === '/api/example') {
              await readJson(request, 1024);
              await analyze(example, exampleLabel, response);
            } else {
              const inputs = readSyntheticUpload(await readJson(request, bodyLimit));
              await analyze(inputs, inputs.map(({ filename }) => filename).join(' + '), response);
            }
          } finally { analyzing = false; }
          return;
        }
        const open = /^\/api\/packets\/([0-9a-f-]+)\/open$/.exec(path)?.[1];
        if (open) {
          z.strictObject({}).parse(await readJson(request, 1024));
          const state = requireStore().open(open);
          json(response, 200, present(state));
          return;
        }
        const task = /^\/api\/packets\/([0-9a-f-]+)\/tasks\/([0-9a-f]+)$/.exec(path);
        if (task?.[1] && task[2]) {
          const action = await readJson(request, demo ? 1024 : 8192);
          if (demo && (!action || typeof action !== 'object' || !('action' in action) || !['approve', 'assign', 'reassign', 'complete'].some((allowed) => allowed === action.action))) {
            throw new WorkflowError(403, 'The public demo keeps a fixed set of fictional instructions.');
          }
          const state = requireStore().apply(task[1], task[2], action);
          json(response, 200, present(state));
          return;
        }
      }
      throw new WorkflowError(404, 'The requested page was not found.');
    } catch (error) {
      if (response.destroyed) return;
      if (!request.complete) response.setHeader('Connection', 'close');
      if (error instanceof WorkflowError) {
        if (error.status === 429) response.setHeader('Retry-After', '1');
        json(response, error.status, { error: error.message });
      }
      else if (error instanceof z.ZodError) json(response, 400, { error: 'Check the clarification details and try again.' });
      else { console.error('Workspace operation failed', error instanceof Error ? error.name : 'UnknownError'); json(response, 500, { error: 'The workspace could not load or save this change. Try again.' }); }
    }
  });
  server.maxConnections = demo ? 128 : 32;
  if (demo) server.on('close', () => demo.close());
  return server;
}
