import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { DocumentInput, Evidence, SourceDocument, SourceLine } from './contracts.ts';

const maxBytes = 2 * 1024 * 1024;
const maximumPages = 12;
const require = createRequire(import.meta.url);

async function readPdf(bytes: Uint8Array): Promise<SourceLine[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const standardFonts = `${join(dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts').replaceAll('\\', '/')}/`;
  const loading = getDocument({
    data: Uint8Array.from(bytes), standardFontDataUrl: standardFonts,
    useSystemFonts: false, isEvalSupported: false, stopAtErrors: true,
  });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > maximumPages) throw new Error(`PDF supports up to ${maximumPages} pages.`);
    const lines: SourceLine[] = [];
    for (let page = 1; page <= pdf.numPages; page += 1) {
      const content = await (await pdf.getPage(page)).getTextContent();
      const rows: string[] = [];
      let row = '';
      let baseline: number | undefined;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const y = item.transform[5];
        if (row && baseline !== undefined && y !== undefined && Math.abs(baseline - y) > 2) {
          rows.push(row);
          row = '';
        }
        row += item.str;
        baseline = y;
        if (item.hasEOL) {
          rows.push(row);
          row = '';
        }
      }
      if (row) rows.push(row);
      if (!rows.some((text) => text.trim())) throw new Error(`PDF page ${page} has no readable text layer.`);
      lines.push(...rows.map((text, index) => ({ page, line: index + 1, text })));
    }
    return lines;
  } finally {
    await loading.destroy();
  }
}

export async function parsePacket(inputs: DocumentInput[]): Promise<SourceDocument[]> {
  if (inputs.length < 1 || inputs.length > 2) throw new Error('Provide one or two synthetic source documents.');

  const documents = await Promise.all(inputs.map(async ({ filename, bytes }, index): Promise<SourceDocument> => {
    if (!bytes.length || bytes.length > maxBytes) throw new Error(`${filename}: file must be between 1 byte and 2 MiB.`);
    const signature = Buffer.from(bytes.subarray(0, 5)).toString('ascii');
    const extension = filename.split('.').at(-1)?.toLowerCase();
    if (extension !== 'pdf' && extension !== 'txt') throw new Error(`${filename}: use a PDF or a UTF-8 text file.`);
    if ((extension === 'pdf') !== (signature === '%PDF-')) throw new Error(`${filename}: file contents do not match its extension.`);

    const lines = extension === 'pdf'
      ? await readPdf(bytes)
      : new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r\n?|\n/).map((text, row) => ({ page: 1, line: row + 1, text }));

    if (!lines.some(({ text }) => text.trim())) throw new Error(`${filename}: no readable text.`);
    if (lines.length > 150 || lines.some(({ text }) => text.length > 3000 || /[\u0000\uFFFD]/u.test(text))) {
      throw new Error(`${filename}: source exceeds the supported line limits or has unreadable characters.`);
    }
    const digest = createHash('sha256').update(bytes).digest('hex');
    return { id: `document-${index + 1}`, digest, filename, format: extension === 'pdf' ? 'pdf' : 'text', pages: lines.at(-1)!.page, lines };
  }));
  if (new Set(documents.map(({ digest }) => digest)).size !== documents.length) throw new Error('Duplicate source document.');
  return documents;
}

export function citeLine(document: SourceDocument, line: SourceLine): Evidence {
  return { documentId: document.id, digest: document.digest, page: line.page, line: line.line, start: 0, end: line.text.length, quote: line.text };
}

export function resolveEvidence(documents: SourceDocument[], evidence: Evidence): SourceLine | undefined {
  const document = documents.find(({ id, digest }) => id === evidence.documentId && digest === evidence.digest);
  const line = document?.lines.find(({ page, line }) => page === evidence.page && line === evidence.line);
  if (!line || evidence.start < 0 || evidence.start >= evidence.end || evidence.end > line.text.length) return;
  if (line.text.slice(evidence.start, evidence.end) === evidence.quote) return line;
}
