import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { createLocalModel } from '../src/model.ts';
import { extractPacket } from '../src/pipeline.ts';
import { loadSmokePackets } from './synthetic-packets.ts';

const inputs = process.argv.slice(2);
if (inputs[0] !== '--smoke' && inputs[0] !== '--synthetic') {
  throw new Error('Use --smoke or --synthetic path/to/example.pdf [example.txt]. Only synthetic sources are allowed.');
}
if (inputs[0] === '--smoke' && inputs.length !== 1) throw new Error('--smoke takes no file paths.');
const packets = inputs[0] === '--smoke' ? await loadSmokePackets() : [{
  id: 'local-synthetic',
  documents: await Promise.all(inputs.slice(1).map(async (path) => ({ filename: basename(path), bytes: await readFile(path) }))),
}];
const startTraining = performance.now();
const model = await createLocalModel();
const trainingMs = Math.round(performance.now() - startTraining);
const results = [];
for (const packet of packets) {
  const start = performance.now();
  const result = await extractPacket(packet.documents, model);
  results.push({ id: packet.id, elapsedMs: Math.round(performance.now() - start), ...result });
}
const output = new URL('../artifacts/local/extraction.json', import.meta.url);
await mkdir(new URL('.', output), { recursive: true });
await writeFile(output, `${JSON.stringify({
  runtime: {
    node: process.version, platform: process.platform, architecture: process.arch, cpu: cpus()[0]?.model,
    logicalProcessors: availableParallelism(), systemRamMiB: Math.round(totalmem() / 2 ** 20),
    peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
  },
  model: model.name, trainingExamples: model.trainingExamples, trainingDigest: model.trainingDigest, trainingMs, results,
}, null, 2)}\n`, 'utf8');
console.log(`Model: ${model.name}. Trained from ${model.trainingExamples} examples in ${trainingMs} ms.`);
for (const { id, documents, candidates, tasks, findings, elapsedMs } of results) {
  console.log(`${id}: ${documents.length} documents, ${candidates.length} candidates, ${tasks.length} verified tasks, ${findings.length} findings (${elapsedMs} ms)`);
  for (const task of tasks) console.log(`  ${task.status}: ${task.description}`);
  for (const finding of findings) console.log(`  ${finding.type}: ${finding.message}`);
}
