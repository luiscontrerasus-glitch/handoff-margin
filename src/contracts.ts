import { z } from 'zod';

export const taskKinds = ['attend', 'schedule', 'print', 'bring', 'submit', 'call_equipment', 'pick_up'] as const;
export const taskKind = z.enum(taskKinds);
export type TaskKind = z.infer<typeof taskKind>;

export const evidenceSchema = z.strictObject({
  documentId: z.string().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  page: z.number().int().positive(),
  line: z.number().int().positive(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  quote: z.string().min(1).max(3000),
}).refine(({ start, end }) => start < end);
export type Evidence = z.infer<typeof evidenceSchema>;

export const candidateSchema = z.strictObject({
  kind: taskKind,
  evidence: evidenceSchema,
  date: z.string().max(80).nullable(),
  phone: z.string().max(40).nullable(),
  confidence: z.number().min(0).max(1).optional(),
});
export const predictionSchema = z.array(candidateSchema).max(300);
export type Candidate = z.infer<typeof candidateSchema>;

const sourceLineSchema = z.strictObject({ page: z.number().int().positive(), line: z.number().int().positive(), text: z.string().max(3000) });
export type SourceLine = z.infer<typeof sourceLineSchema>;

export const sourceDocumentSchema = z.strictObject({
  id: z.string().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  filename: z.string().min(1),
  format: z.enum(['text', 'pdf']),
  pages: z.number().int().positive().max(12),
  lines: z.array(sourceLineSchema).min(1).max(150),
});
export type SourceDocument = z.infer<typeof sourceDocumentSchema>;

export interface DocumentInput {
  filename: string;
  bytes: Uint8Array;
}

export interface Extractor {
  name: string;
  predict(documents: SourceDocument[], signal: AbortSignal): Promise<unknown>;
}

export interface VerifiedTask {
  id: string;
  kind: TaskKind;
  description: string;
  target: string;
  visitId: string | null;
  date: string | null;
  phone: string | null;
  location: string | null;
  time: string | null;
  evidence: Evidence[];
  status: TaskStatus;
}

export const taskStatuses = ['ready_for_review', 'needs_clarification', 'cancelled', 'superseded', 'rejected'] as const;
export type TaskStatus = typeof taskStatuses[number];
export const issueCategories = ['date', 'time', 'location', 'phone', 'purpose', 'authority', 'condition', 'cancellation', 'supersession', 'evidence', 'action', 'context'] as const;
export type IssueCategory = typeof issueCategories[number];
export type ReasonCode = 'source_supported' | 'invalid_citation' | 'unrelated_action' | 'unsupported_field' | 'historical_source' | 'clinical_content'
  | 'missing_detail' | 'unclear_detail' | 'unresolved_condition' | 'incompatible_instructions' | 'uncertain_identity'
  | 'explicit_cancellation' | 'explicit_supersession' | 'uncertain_precedence';

export interface Finding {
  type: 'invalid_evidence' | 'unsupported_action' | 'unsupported_field' | 'missing_detail' | 'ambiguity' | 'contradiction' | 'cancellation' | 'supersession';
  code: ReasonCode;
  category: IssueCategory;
  taskIds: string[];
  message: string;
  evidence: Evidence[];
}

export interface DecisionRecord {
  candidateIndex: number;
  kind: TaskKind;
  proposedAction: string;
  proposedFields: { date: string | null; phone: string | null };
  taskId: string | null;
  status: TaskStatus;
  extractionConfidence: number | null;
  evidenceValidity: 'supported' | 'invalid_citation' | 'unsupported_action' | 'unsupported_field';
  supportingEvidence: Evidence[];
  conflictingEvidence: Evidence[];
  supersessionEvidence: Evidence[];
  reasonCodes: ReasonCode[];
  missingInformation: IssueCategory[];
  conditions: string[];
  reviewerChecks: string[];
}
