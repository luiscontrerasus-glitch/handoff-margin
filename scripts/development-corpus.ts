import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { validateBenchmarkLabels } from '../src/benchmark.ts';
import { issueCategories, taskKind } from '../src/contracts.ts';
import type { SourceDocument } from '../src/contracts.ts';
import { renderSyntheticPdf } from './synthetic-packets.ts';

const sourceRef = z.tuple([z.number().int().nonnegative(), z.number().int().positive()]);
const excludedItem = z.tuple([z.string(), z.string(), z.array(sourceRef)]);
const fixture = z.strictObject({
  id: z.string(), family: z.string(),
  documents: z.array(z.strictObject({ filename: z.string(), lines: z.array(z.string()) })),
  tasks: z.array(z.tuple([
    z.string(), taskKind, z.string(), z.string(), z.string().nullable(), z.string().nullable(), z.string().nullable(), z.array(sourceRef),
  ])),
  findings: z.array(z.tuple([z.string(), z.enum(issueCategories), z.array(z.string()), z.array(sourceRef)])),
  excluded: z.array(excludedItem).optional(),
});
const labelFields = z.strictObject({
  visitId: z.string().optional(), time: z.string().optional(), actionEvidence: z.array(sourceRef).optional(), allEvidenceRequired: z.literal(false).optional(),
});
const auditedPacket = z.strictObject({
  templates: z.array(z.string()).min(1), note: z.string().min(1), fields: z.record(z.string(), labelFields).optional(),
  excluded: z.array(excludedItem).optional(), removeFindings: z.array(z.tuple([z.string(), z.enum(issueCategories)])).optional(),
});
const auditSchema = z.strictObject({ origin: z.literal('developer_reviewed_synthetic'), packets: z.record(z.string(), auditedPacket) });
type Fixture = z.infer<typeof fixture>;
type AuditedPacket = z.infer<typeof auditedPacket>;

const readFixture = async (path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

export async function loadDevelopmentFixtures(expanded: boolean) {
  const paths = ['../benchmark/stress/packets.json', ...(expanded ? ['../benchmark/development/packets.json'] : [])];
  return (await Promise.all(paths.map(async (path) => z.array(fixture).parse(await readFixture(path))))).flat();
}

export async function loadDevelopmentAudit(fixtures: Fixture[]) {
  const audit = auditSchema.parse(await readFixture('../benchmark/development/audit-v2.json'));
  if (fixtures.map(({ id }) => id).sort().join('\n') !== Object.keys(audit.packets).sort().join('\n')) throw new Error('The developer audit must cover each fixture exactly once.');
  return audit;
}

export function fixtureInputs(packet: Fixture) {
  return packet.documents.map(({ filename, lines }) => ({
    filename, bytes: filename.endsWith('.pdf') ? renderSyntheticPdf(lines) : Buffer.from(lines.join('\n'), 'utf8'),
  }));
}

export function fixtureLabels(packet: Fixture, documents: SourceDocument[], audit?: AuditedPacket) {
  const evidence = (references: z.infer<typeof sourceRef>[]) => references.map(([document, line]) => {
    const original = packet.documents[document];
    const quote = original?.lines[line - 1];
    if (!original || !quote) throw new Error(`${packet.id}: bad authored evidence reference.`);
    return { filename: original.filename, page: 1, line, start: 0, end: quote.length, quote };
  });
  for (const id of Object.keys(audit?.fields ?? {})) {
    if (!packet.tasks.some(([taskId]) => taskId === id)) throw new Error(`${packet.id}: unknown audited assertion ${id}.`);
  }
  for (const [type, field] of audit?.removeFindings ?? []) {
    if (!packet.findings.some(([priorType, priorField]) => priorType === type && priorField === field)) throw new Error(`${packet.id}: audited finding ${type}:${field} does not exist.`);
  }
  return validateBenchmarkLabels({
    version: 1, packetId: packet.id, split: 'development', scenarioFamily: packet.family,
    templateFamily: audit?.templates[0] ?? `stress:${packet.family}`,
    ...(audit ? { sourceTemplateFamilies: audit.templates } : {}),
    review: { status: 'provisional', ...(audit ? { origin: 'developer_reviewed_synthetic' } : {}), annotators: [], decisions: [] },
    tasks: packet.tasks.map(([id, kind, entity, expectedState, date, phone, location, sources]) => {
      const { actionEvidence, ...fields } = audit?.fields?.[id] ?? {};
      return { id, kind, entity, expectedState, date, phone, location, ...fields, evidence: evidence(sources), ...(actionEvidence ? { actionEvidence: evidence(actionEvidence) } : {}) };
    }),
    findings: packet.findings.filter(([type, field]) => !audit?.removeFindings?.some(([removedType, removedField]) => type === removedType && field === removedField))
      .map(([type, field, taskIds, sources]) => ({ type, field, taskIds, evidence: evidence(sources), searchedScope: type === 'missing_detail' ? 'All documents in the synthetic packet.' : null })),
    excluded: [...(packet.excluded ?? []), ...(audit?.excluded ?? [])].map(([id, reason, sources]) => ({ id, reason, evidence: evidence(sources) })),
  }, documents);
}
