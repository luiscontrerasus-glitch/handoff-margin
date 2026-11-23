import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { predictionSchema, sourceDocumentSchema } from '../src/contracts.ts';
import { verifyCandidates } from '../src/pipeline.ts';

const archive = z.object({ results: z.array(z.object({
  id: z.string().min(1),
  documents: z.array(sourceDocumentSchema).min(1).max(2),
  candidates: predictionSchema,
  tasks: z.array(z.unknown()),
  findings: z.array(z.unknown()),
  decisions: z.array(z.unknown()),
})).min(1) });
const path = process.argv[2] ?? new URL('../artifacts/local/extraction.json', import.meta.url);
const { results } = archive.parse(JSON.parse(await readFile(path, 'utf8')));
for (const { id, documents, candidates, tasks, findings, decisions } of results) {
  assert.deepEqual(verifyCandidates(documents, candidates), { tasks, findings, decisions }, `${id}: saved decisions differ from replay`);
  console.log(`${id}: replay matched ${tasks.length} tasks, ${findings.length} findings, and ${decisions.length} decisions.`);
}
