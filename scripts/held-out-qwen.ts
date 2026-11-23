import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, open, readFile, stat, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { SourceDocument } from '../src/contracts.ts';
import { flattenedSourceLines, qwenResponseSchema } from '../src/qwen-projection.ts';
import { qwenTrace } from './capture-development-qwen.ts';
import { hashJson, repo, sha } from './held-out-inputs.ts';

const exec = promisify(execFile);
const shape = z.toJSONSchema(qwenResponseSchema);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const frozenQwen = z.looseObject({ model: z.string(), weightSha256: digest, runtimeExecutableSha256: digest, runtimeVersion: z.string(),
  prompt: z.string(), promptSha256: digest, settings: z.strictObject({ seed: z.number(), temperature: z.number(), max_tokens: z.number(), context: z.number(),
    threads: z.number(), gpuLayers: z.number(), device: z.string(), timeoutMs: z.number(),
  }) });
export const heldOutTrace = qwenTrace.extend({ sourceHash: digest });
type Trace = z.infer<typeof heldOutTrace>;

async function fileHash(path: string) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest('hex');
}

export async function checkQwen(config: z.infer<typeof frozenQwen>, paths: string[]) {
  const path = (index: number, fallback: string) => paths[index] ? resolve(paths[index]) : fileURLToPath(new URL(`artifacts/local/model-lab/${fallback}`, repo));
  const modelPath = path(0, 'qwen3-4b-instruct-2507-q4_k_m.gguf');
  const runtimePath = path(1, 'llama-b12633-vulkan/llama-server.exe');
  const [weightSha, binarySha, runtimeVersion] = await Promise.all([fileHash(modelPath), fileHash(runtimePath),
    exec(runtimePath, ['--version'], { cwd: dirname(runtimePath), windowsHide: true, timeout: 15000 })]);
  if (weightSha !== config.weightSha256 || binarySha !== config.runtimeExecutableSha256
    || `${runtimeVersion.stdout}${runtimeVersion.stderr}`.trim() !== config.runtimeVersion || sha(config.prompt) !== config.promptSha256) {
    throw new Error('Qwen weights, executable, or prompt differ from the frozen configuration.');
  }
  return { modelPath, runtimePath, config };
}

async function peakRam(pid: number | undefined) {
  if (!pid || process.platform !== 'win32') return null;
  try {
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).PeakWorkingSet64`], { windowsHide: true, timeout: 8000 });
    return Math.round(Number(stdout.trim()) / 2 ** 20);
  } catch { return null; }
}

export async function captureQwen(packets: Array<{ id: string; documents: SourceDocument[]; parserError: string | null }>,
  { modelPath, runtimePath, config }: Awaited<ReturnType<typeof checkQwen>>, directory: URL) {
  const { model, prompt, settings } = config;
  const port = Number(process.env.CARERELAY_QWEN_PORT ?? 48923);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a valid loopback port.');
  const endpoint = `http://127.0.0.1:${port}`;
  // A responding server from another run must never receive these requests.
  if (await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false)) throw new Error('The requested Qwen loopback port already has an HTTP server.');
  const log = new URL('llama.log', directory);
  const trace = new URL('qwen-traces.jsonl', directory);
  await writeFile(trace, '', { flag: 'wx' });
  const descriptor = await open(log, 'wx');
  const begin = performance.now();
  const server = spawn(runtimePath, ['--model', modelPath, '--alias', model, '--host', '127.0.0.1', '--port', String(port), '--ctx-size', String(settings.context),
    '--parallel', '1', '--threads', String(settings.threads), '--n-gpu-layers', String(settings.gpuLayers), '--no-ui', '-lv', '4', '--device', settings.device],
  { cwd: dirname(runtimePath), windowsHide: true, stdio: ['ignore', descriptor.fd, descriptor.fd] });
  const serverExited = once(server, 'exit').catch(() => undefined);
  try {
    let ready = false;
    for (const deadline = Date.now() + 60_000; Date.now() < deadline && server.exitCode === null; await delay(400)) {
      ready = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(1800) }).then((response) => response.ok, () => false);
      if (ready) break;
    }
    if (!ready) throw new Error('Frozen Qwen runtime did not start. Check attempt llama.log.');
    const coldStartMs = Math.round(performance.now() - begin);
    const responses: Trace[] = [];
    for (const { id, documents, parserError } of packets) {
      if (parserError) continue;
      const row: Trace = { packetId: id, raw: '', finishReason: null, failure: null, failureMessage: null, qwenMs: 0, sourceHash: hashJson(documents) };
      const start = performance.now();
      try {
        const lines = flattenedSourceLines(documents).map(({ line }, i) => ({ line: i + 1, text: line.text }));
        const response = await fetch(`${endpoint}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(settings.timeoutMs), body: JSON.stringify({ model, seed: settings.seed, temperature: settings.temperature, max_tokens: settings.max_tokens,
            stream: false, response_format: { type: 'json_schema', schema: shape }, chat_template_kwargs: { enable_thinking: false },
            messages: [{ role: 'system', content: prompt }, { role: 'user', content: JSON.stringify(lines) }],
          }) });
        if (!response.ok) throw new Error(`Runtime returned HTTP ${response.status}.`);
        const completion = z.object({ choices: z.array(z.object({ finish_reason: z.string().nullable(), message: z.object({ content: z.string() }) })).min(1) }).parse(await response.json());
        row.finishReason = completion.choices[0]!.finish_reason;
        row.raw = completion.choices[0]!.message.content;
        try { qwenResponseSchema.parse(JSON.parse(row.raw)); }
        catch { row.failure = 'malformed'; row.failureMessage = 'Constrained response did not satisfy the extraction schema.'; }
      } catch (error) { row.failure = 'runtime'; row.failureMessage = error instanceof Error ? error.message : String(error); }
      row.qwenMs = performance.now() - start;
      responses.push(row);
      await appendFile(trace, `${JSON.stringify(row)}\n`);
      console.log(`Qwen ${responses.length}/${packets.length} · ${id} · ${Math.round(row.qwenMs)} ms${row.failure ? ` (${row.failure})` : ''}`);
    }
    const allocations = (await readFile(log, 'utf8')).split(/\r?\n/).filter((line) => /(?:model|KV|compute|output) buffer size/i.test(line));
    return { responses, runtime: { version: config.runtimeVersion, coldStartMs, peakWorkingSetMiB: await peakRam(server.pid), ggufBytes: (await stat(modelPath)).size,
      allocations, sha256: config.weightSha256, config: settings, promptSha256: config.promptSha256,
    } };
  } finally {
    server.kill();
    await Promise.race([serverExited, delay(5000, undefined, { ref: false })]);
    await descriptor.close();
  }
}
