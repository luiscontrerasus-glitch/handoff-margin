import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { DecisionRecord } from './contracts.ts';

const attribution = z.string().trim().min(1).max(160);
const reportSchema = z.strictObject({
  recordedBy: attribution,
  attributedTo: attribution,
  receivedAt: z.iso.datetime({ offset: true }),
  channel: z.enum(['phone', 'written_note', 'in_person', 'other']),
  statement: z.string().trim().min(1).max(2000),
});

const reviewSchema = z.strictObject({
  reviewedBy: attribution,
  reviewedAt: z.iso.datetime({ offset: true }),
  status: z.enum(['provenance_checked', 'needs_verification']),
  note: z.string().trim().min(1).max(1000),
});

type Review = z.infer<typeof reviewSchema>;
export type ClarificationRecord = Readonly<z.infer<typeof reportSchema> & {
  id: string;
  taskId: string;
  sourceDigests: readonly string[];
  reviews: readonly Review[];
}>;

export function recordClarification(decision: DecisionRecord, input: unknown): ClarificationRecord {
  if (decision.status !== 'needs_clarification' || !decision.taskId) throw new Error('A clarification needs a blocked task.');
  const report = reportSchema.parse(input);
  const sourceDigests = [...new Set([...decision.supportingEvidence, ...decision.conflictingEvidence].map(({ digest }) => digest))].sort();
  const id = createHash('sha256').update(JSON.stringify([decision.taskId, sourceDigests, report])).digest('hex');
  return { ...report, id, taskId: decision.taskId, sourceDigests, reviews: [] };
}

export function appendClarificationReview(record: ClarificationRecord, input: unknown): ClarificationRecord {
  const review = reviewSchema.parse(input);
  const last = record.reviews.at(-1);
  if (Date.parse(review.reviewedAt) < Date.parse(last?.reviewedAt ?? record.receivedAt)) throw new Error('Review time precedes the latest clarification event.');
  return { ...record, reviews: [...record.reviews, review] };
}
