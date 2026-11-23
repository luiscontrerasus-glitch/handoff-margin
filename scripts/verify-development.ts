import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { packetLabels } from '../src/benchmark.ts';
import { buildErrorLedger } from '../src/error-ledger.ts';
import { evaluationArchive, scoreArchive } from '../src/evaluation.ts';
import { artifactIntegrity, ledgerJsonl } from './development-artifacts.ts';

const directory = process.argv[2] ? new URL('./', pathToFileURL(`${process.argv[2]}/`)) : new URL('../benchmark/results/m4-development/', import.meta.url);
const json = async (name: string) => JSON.parse(await readFile(new URL(name, directory), 'utf8'));
assert.deepEqual(await artifactIntegrity(directory), await json('integrity.json'), 'Archived artifact digests or byte counts differ.');
const archive = evaluationArchive.parse(await json('predictions.json'));
const labels = (await json('labels.json') as unknown[]).map((row) => packetLabels.parse(row));
const reproduced = scoreArchive(archive, labels, 'development');
assert.deepEqual(reproduced, await json('metrics.json'), 'Recomputed development metrics differ.');
assert.equal(ledgerJsonl(buildErrorLedger(archive, labels, reproduced)), await readFile(new URL('errors.jsonl', directory), 'utf8'), 'Recomputed error ledger differs.');
console.log(`Verified all archived artifact digests and reproduced all five systems' metrics and error ledger on ${reproduced.packetCount} development packets.`);
