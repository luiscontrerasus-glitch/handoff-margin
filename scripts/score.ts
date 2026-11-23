import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { evaluationArchive, scoreArchive } from '../src/evaluation.ts';

const root = new URL('../artifacts/local/', import.meta.url);
const [archivePath, labelsPath, requestedSplit, outputPath] = process.argv.slice(2);
const split = z.enum(['smoke', 'development', 'held_out']).parse(requestedSplit ?? 'development');
const archive = evaluationArchive.parse(JSON.parse(await readFile(archivePath ?? new URL('stress-predictions.json', root), 'utf8')));
const labels = z.array(z.unknown()).parse(JSON.parse(await readFile(labelsPath ?? new URL('stress-labels.json', root), 'utf8')));
const scored = scoreArchive(archive, labels, split);
await mkdir(root, { recursive: true });
await writeFile(outputPath ?? new URL(`${split}-scores.json`, root), `${JSON.stringify(scored, null, 2)}\n`);
console.log(`${scored.split}: ${scored.packetCount} packets (${scored.provisionalPackets} provisional).`);
for (const { system, metrics } of scored.systems) {
  const count = (metric: { numerator: number; denominator: number }) => `${metric.numerator}/${metric.denominator}`;
  console.log(`${system}: proposal recall ${count(metrics.proposalRecall)}, retained ${count(metrics.retained)}, false blocks ${count(metrics.falseBlocked)}, ${metrics.wrongEligiblePer100.numerator} bad eligible across ${metrics.wrongEligiblePer100.denominator} packets, unsafe withheld ${count(metrics.unsafeWithheld)}.`);
}
