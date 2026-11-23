import { DemoSessions } from '../src/demo-sessions.ts';
import { extractContextPacket } from '../src/research-v3/pipeline.ts';
import { createWorkspaceServer } from '../src/workspace-server.ts';
import { loadHarborDemo } from './harbor-demo.ts';

const origin = process.env.HANDOFF_DEMO_ORIGIN ? new URL(process.env.HANDOFF_DEMO_ORIGIN) : null;
const host = origin ? '0.0.0.0' : '127.0.0.1';
const port = Number(process.env.PORT ?? 4179);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set PORT to a valid TCP port.');

const example = await loadHarborDemo();
const demo = new DemoSessions(origin, example, await extractContextPacket(example));
const server = createWorkspaceServer({ demo, example });
server.listen(port, host, () => console.log(`Handoff Margin sample-only demo: ${origin?.origin ?? `http://${host}:${port}`}`));
const shutdown = () => server.close();
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
