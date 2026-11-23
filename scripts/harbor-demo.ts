import { readFile } from 'node:fs/promises';

export function loadHarborDemo() {
  return Promise.all(['harbor-instructions.pdf', 'harbor-updates.txt'].map(async (filename) => ({
    filename, bytes: await readFile(new URL(`../benchmark/demo-v3/${filename}`, import.meta.url)),
  })));
}
