import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { DocumentInput } from '../src/contracts.ts';

const packetSchema = z.strictObject({
  id: z.string().min(1),
  documents: z.array(z.strictObject({ filename: z.string(), lines: z.array(z.string()) })).min(1).max(2),
});

export function renderSyntheticPdf(lines: string[]): Uint8Array {
  if (lines.some((line) => /[^ -~]/.test(line))) throw new Error('Smoke PDF renderer supports printable ASCII.');
  const body = lines.map((line) => `(${line.replaceAll(/([\\()])/g, '\\$1')}) Tj T*`).join('\n');
  const stream = `BT /F1 11 Tf 14 TL 54 750 Td\n${body}\nET\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let file = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(file.length).padStart(10, '0')} 00000 n \n`);
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = file.length;
  file += `xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(file, 'ascii');
}

export async function loadSmokePackets(): Promise<{ id: string; documents: DocumentInput[] }[]> {
  const source = await readFile(new URL('../benchmark/smoke/packets.json', import.meta.url), 'utf8');
  return z.array(packetSchema).parse(JSON.parse(source)).map((packet) => ({
    id: packet.id,
    documents: packet.documents.map(({ filename, lines }) => ({
      filename,
      bytes: filename.endsWith('.pdf') ? renderSyntheticPdf(lines) : Buffer.from(lines.join('\n'), 'utf8'),
    })),
  }));
}
