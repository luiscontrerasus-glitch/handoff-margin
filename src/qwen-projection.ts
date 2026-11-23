import { z } from 'zod';
import { taskKind } from './contracts.ts';
import type { Candidate, Evidence, SourceDocument, VerifiedTask } from './contracts.ts';

export const qwenResponseSchema = z.strictObject({ tasks: z.array(z.strictObject({
  line: z.number().int().positive(), kind: taskKind, quote: z.string().min(1).max(3000), target: z.string().min(1).max(240),
  date: z.string().max(80).nullable(), phone: z.string().max(40).nullable(),
})).max(30) });
type QwenRow = z.infer<typeof qwenResponseSchema>['tasks'][number];

export function flattenedSourceLines(documents: SourceDocument[]) {
  return documents.flatMap((document) => document.lines.filter(({ text }) => text.trim()).map((line) => ({ document, line })));
}

function uniqueMatch(text: string, quote: string): number {
  const start = text.indexOf(quote);
  return start >= 0 && text.lastIndexOf(quote) === start ? start : -1;
}

// ASCII case folding has one output code unit for each original code unit.
const foldCase = (text: string) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

export function projectQwenResponse(documents: SourceDocument[], response: z.infer<typeof qwenResponseSchema>) {
  const lines = flattenedSourceLines(documents);
  return response.tasks.map((row, index) => projectRow(lines, row, index));
}

function projectRow(lines: ReturnType<typeof flattenedSourceLines>, row: QwenRow, index: number) {
  const known = lines[row.line - 1];
  const exactStart = known ? uniqueMatch(known.line.text, row.quote) : -1;
  const foldedStart = known && exactStart < 0 ? uniqueMatch(foldCase(known.line.text), foldCase(row.quote)) : -1;
  const start = Math.max(exactStart, 0);
  const evidence: Evidence = {
    documentId: exactStart >= 0 && known ? known.document.id : 'unresolved-citation', digest: known?.document.digest ?? '0'.repeat(64),
    page: known?.line.page ?? 1, line: known?.line.line ?? 1, start, end: start + row.quote.length, quote: row.quote,
  };
  const rawCandidate: Candidate = { kind: row.kind, date: row.date, phone: row.phone, evidence };
  const rawTask: VerifiedTask = {
    id: `proposal-${index}`, kind: row.kind, target: row.target, description: row.quote,
    visitId: exactStart >= 0 ? (/^\s*Visit ([A-Z0-9]+(?:-[A-Z0-9]+)*)\./i.exec(known?.line.text ?? '')?.[1]?.toUpperCase() ?? null) : null,
    date: row.date, phone: row.phone, location: null, time: null, evidence: [evidence], status: 'ready_for_review',
  };
  if (!known || exactStart >= 0) return { rawCandidate, rawTask, verifiedCandidate: rawCandidate, reattachment: null };

  // The fallback requires a complete, unique line on the named document page.
  // It never searches another document or accepts a semantic approximation.
  const fullMatches = foldedStart < 0 ? known.document.lines.filter((line) =>
    line.page === known.line.page && foldCase(line.text) === foldCase(row.quote)) : [];
  const adjacent = fullMatches.length === 1 && Math.abs(fullMatches[0]!.line - known.line.line) === 1 ? fullMatches[0] : undefined;
  if (foldedStart < 0 && !adjacent) return { rawCandidate, rawTask, verifiedCandidate: rawCandidate, reattachment: null };
  const resolvedLine = adjacent ?? known.line;
  const resolvedStart = adjacent ? 0 : foldedStart;

  const source = {
    documentId: known.document.id, digest: known.document.digest, page: resolvedLine.page, line: resolvedLine.line,
    start: resolvedStart, end: resolvedStart + row.quote.length, quote: resolvedLine.text.slice(resolvedStart, resolvedStart + row.quote.length),
  };
  return {
    rawCandidate, rawTask, verifiedCandidate: { ...rawCandidate, evidence: source },
    reattachment: {
      candidateIndex: index, method: adjacent ? 'unique_adjacent_full_line' as const : 'unique_ascii_case_match' as const,
      attemptedQuote: row.quote, declared: { documentId: known.document.id, page: known.line.page, line: known.line.line }, source,
    },
  };
}
