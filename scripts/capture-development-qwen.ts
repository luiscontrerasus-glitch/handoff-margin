import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { evaluationArchive } from '../src/evaluation.ts';

export const qwenTrace = z.object({
  packetId: z.string(), raw: z.string(), finishReason: z.string().nullable(), failure: z.enum(['malformed', 'runtime']).nullable(),
  failureMessage: z.string().nullable(), qwenMs: z.number().nonnegative(),
});
const runtimeSchema = z.looseObject({
  version: z.string(), coldStartMs: z.number(), peakWorkingSetMiB: z.number().nullable(),
  ggufBytes: z.number(), allocations: z.array(z.string()), sha256: z.string(), promptSha256: z.string(), config: z.record(z.string(), z.unknown()),
});
export const qwenCaptureSchema = z.strictObject({
  model: z.string(), runs: z.array(z.object({ id: z.string(), runtime: runtimeSchema })).length(2),
  responses: z.array(qwenTrace.extend({ runId: z.string(), sourceHash: z.string().regex(/^[a-f0-9]{64}$/) })).length(24),
});
export const hashJson = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function capture() {
  const json = async (path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const studies = [
    { id: 'm3-original', archive: '../benchmark/results/qwen-m3/predictions.json', report: '../benchmark/results/qwen-m3/report.json', count: 14 },
    { id: 'm4-additions', archive: '../artifacts/local/qwen-additions-predictions.json', report: '../artifacts/local/qwen-additions-scores.json', count: 10 },
  ];
  const reports = [];
  const responses = [];
  for (const study of studies) {
    const predictions = evaluationArchive.parse(await json(study.archive));
    const report = z.object({ runtime: runtimeSchema, traces: z.array(qwenTrace) }).parse(await json(study.report));
    if (report.traces.length !== study.count || predictions.packets.length !== study.count) throw new Error(`Unexpected packet count in ${study.id}.`);
    reports.push({ id: study.id, runtime: report.runtime });
    for (const trace of report.traces) {
      const packet = predictions.packets.find(({ id }) => id === trace.packetId);
      if (!packet) throw new Error(`Missing source for Qwen trace ${trace.packetId}.`);
      responses.push({ ...trace, runId: study.id, sourceHash: hashJson(packet.documents) });
    }
  }
  const [original, addition] = reports.map(({ runtime }) => runtime);
  if (!original || !addition || original.sha256 !== addition.sha256 || original.promptSha256 !== addition.promptSha256
    || original.version !== addition.version || hashJson(original.config) !== hashJson(addition.config)) throw new Error('The captured Qwen configurations do not match.');
  const result = qwenCaptureSchema.parse({ model: 'Qwen3-4B-Instruct-2507-Q4_K_M', runs: reports, responses });
  if (new Set(responses.map(({ packetId }) => packetId)).size !== 24) throw new Error('The capture contains duplicated packet IDs.');
  await writeFile(new URL('../benchmark/development/qwen-m4-capture.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
}

if (import.meta.main) await capture();
