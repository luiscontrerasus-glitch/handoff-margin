import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const artifactNames = [
  'configuration.json', 'corpus.json', 'labels.json', 'predictions.json', 'metrics.json', 'errors.jsonl', 'runtime.json', 'quote-reattachments.json',
] as const;

export async function artifactIntegrity(directory: URL) {
  return Object.fromEntries(await Promise.all(artifactNames.map(async (name) => {
    const content = await readFile(new URL(name, directory));
    return [name, { bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') }];
  })));
}

export function artifactJson(value: unknown) { return `${JSON.stringify(value, null, 2)}\n`; }
export function ledgerJsonl(rows: unknown[]) { return rows.map((row) => JSON.stringify(row)).join('\n') + '\n'; }
