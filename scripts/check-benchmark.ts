import { readFile } from 'node:fs/promises';
import { assertGroupDisjoint, validateBenchmarkLabels } from '../src/benchmark.ts';
import { parsePacket } from '../src/documents.ts';
import { loadSmokePackets } from './synthetic-packets.ts';

const packet = (await loadSmokePackets()).find(({ id }) => id === 'smoke-appointments');
if (!packet) throw new Error('Missing smoke-appointments packet.');
const sample = JSON.parse(await readFile(new URL('../benchmark/labels/smoke-appointments.json', import.meta.url), 'utf8'));
const labels = validateBenchmarkLabels(sample, await parsePacket(packet.documents));
assertGroupDisjoint([labels]);
console.log(`Validated ${labels.tasks.length} provisional task assertions and ${labels.findings.length} finding in ${labels.packetId}.`);
