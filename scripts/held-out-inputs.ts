import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import type { DocumentInput, SourceDocument } from '../src/contracts.ts';
import { parsePacket } from '../src/documents.ts';
import { artifactJson } from './development-artifacts.ts';

export const repo = new URL('../', import.meta.url);
export const cohort = new URL('benchmark/held-out/', repo);
export const archivePath = new URL('benchmark/results/m5-held-out/', repo);
export const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
export const hashJson = (value: unknown) => sha(JSON.stringify(value));
export const json = async (path: URL) => JSON.parse(await readFile(path, 'utf8'));
export const writeJson = (path: URL, value: unknown) => writeFile(path, artifactJson(value), { flag: 'wx' });
export async function fileDigests(directory: URL, names: string[]) {
  return Object.fromEntries(await Promise.all([...names].sort().map(async (name) => {
    const bytes = await readFile(new URL(name, directory));
    return [name, { sha256: sha(bytes), bytes: bytes.length }];
  })));
}

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const filename = z.string().regex(/^[a-z0-9-]+\.(txt|pdf)$/);
const safeName = (text: string) => /^[a-z0-9-]+$/.test(text);
const documentMetadata = z.strictObject({ filename, templateFamily: z.string().refine(safeName), sha256: hash, bytes: z.number().int().positive() });
export const manifestSchema = z.strictObject({
  version: z.literal(1), provenance: z.literal('original-fictitious-coder-authored'),
  packets: z.array(z.strictObject({ id: z.string().refine(safeName), scenarioFamily: z.string().refine(safeName),
    documents: z.array(documentMetadata).min(1).max(2),
  })).length(30),
});
export type Manifest = z.infer<typeof manifestSchema>;
type ManifestPacket = Manifest['packets'][number];

export async function loadInputs(packet: ManifestPacket): Promise<DocumentInput[]> {
  return Promise.all(packet.documents.map(async (document) => {
    const bytes = await readFile(new URL(`documents/${packet.id}/${document.filename}`, cohort));
    if (bytes.length !== document.bytes || sha(bytes) !== document.sha256) throw new Error(`${packet.id}: source byte digest mismatch.`);
    return { filename: document.filename, bytes };
  }));
}

type ReadPacket = { id: string; inputs: DocumentInput[]; documents: SourceDocument[]; parseMs: number; parserError: string | null };
export async function readPackets(manifest: Manifest, reference: Map<string, SourceDocument[]> = new Map()): Promise<ReadPacket[]> {
  const packets: ReadPacket[] = [];
  for (const packet of manifest.packets) {
    const inputs = await loadInputs(packet);
    const start = performance.now();
    let documents: SourceDocument[];
    let parserError: string | null = null;
    try { documents = await parsePacket(inputs); }
    catch (error) {
      parserError = error instanceof Error ? error.message : String(error);
      const transcription = reference.get(packet.id);
      if (!transcription || transcription.length !== packet.documents.length || transcription.some((document, index) =>
        document.digest !== packet.documents[index]!.sha256 || document.filename !== packet.documents[index]!.filename)) {
        throw new Error(`${packet.id}: source transcription required for parser error (${parserError}).`);
      }
      documents = transcription;
    }
    packets.push({ id: packet.id, inputs, documents, parserError, parseMs: performance.now() - start });
  }
  return packets;
}

export async function verifySourceMetadata(manifest: Manifest) {
  const development = z.array(z.object({ packetId: z.string(), scenarioFamily: z.string(), sourceTemplateFamilies: z.array(z.string()),
    documents: z.array(z.object({ sha256: hash })),
  })).parse(await json(new URL('benchmark/results/m4-development/corpus.json', repo)));
  const checks = {
    packet: new Set(development.map(({ packetId }) => packetId)),
    scenario: new Set(development.map(({ scenarioFamily }) => scenarioFamily)),
    template: new Set(development.flatMap(({ sourceTemplateFamilies }) => sourceTemplateFamilies)),
    digest: new Set(development.flatMap(({ documents }) => documents.map(({ sha256 }) => sha256))),
  };
  const present = (await readdir(new URL('documents/', cohort), { recursive: true, withFileTypes: true }));
  const expectedDocs = manifest.packets.reduce((total, packet) => total + packet.documents.length, 0);
  if (present.filter((entry) => entry.isFile()).length !== expectedDocs || present.some((entry) => entry.isSymbolicLink())) throw new Error('Source directory does not match manifest shape.');
  const ids = new Set<string>();
  const seenDigests = new Set<string>();
  for (const packet of manifest.packets) {
    if (checks.packet.has(packet.id) || checks.scenario.has(packet.scenarioFamily) || ids.has(packet.id)) throw new Error(`${packet.id}: packet or scenario split collision.`);
    ids.add(packet.id);
    for (const source of packet.documents) {
      if (checks.template.has(source.templateFamily) || checks.digest.has(source.sha256) || seenDigests.has(source.sha256)) throw new Error(`${packet.id}: template or source digest collision.`);
      seenDigests.add(source.sha256);
    }
  }
  // Recompute exact hashes before exposing any parsed text.
  await Promise.all(manifest.packets.map(loadInputs));
  return { packetCount: manifest.packets.length, documentCount: expectedDocs, exactDigestCollisions: 0, metadataCollisions: 0 };
}
