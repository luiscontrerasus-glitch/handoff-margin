import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { appendClarificationReview, recordClarification } from './clarifications.ts';
import type { ClarificationRecord } from './clarifications.ts';
import type { DocumentInput, VerifiedTask } from './contracts.ts';
import { resolveEvidence } from './documents.ts';
import type { extractPacket } from './pipeline.ts';

export const caregivers = ['Avery Chen', 'Morgan Brooks', 'Jamie Rivera'] as const;
const coordinator = 'Demo coordinator';
const workflowVersion = 'm3-m2-verifier-v1';
type Audit = Awaited<ReturnType<typeof extractPacket>>;
type EventName = 'approved' | 'assigned' | 'reassigned' | 'completed' | 'clarification_recorded' | 'clarification_reviewed';
type WorkflowStatus = VerifiedTask['status'] | 'approved' | 'assigned' | 'completed';

const actionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('approve') }),
  z.strictObject({ action: z.literal('assign'), caregiver: z.enum(caregivers) }),
  z.strictObject({ action: z.literal('reassign'), caregiver: z.enum(caregivers) }),
  z.strictObject({ action: z.literal('complete') }),
  z.strictObject({ action: z.literal('record_clarification'), attributedTo: z.string(), receivedAt: z.string(), channel: z.enum(['phone', 'written_note', 'in_person', 'other']), statement: z.string() }),
  z.strictObject({ action: z.literal('review_clarification'), recordId: z.string(), note: z.string() }),
]);

interface ReviewEvent {
  id: number;
  taskId: string;
  type: EventName;
  at: string;
  caregiver?: string;
  clarification?: ClarificationRecord;
}

interface PacketRow { id: string; label: string; createdAt: string; audit: string }
interface PacketSummary { id: string; label: string; createdAt: string }

export class WorkflowError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class WorkflowStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS packets (
        id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL, created_at TEXT NOT NULL, audit TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS source_files (
        packet_id TEXT NOT NULL REFERENCES packets(id), id TEXT NOT NULL,
        filename TEXT NOT NULL, format TEXT NOT NULL, bytes BLOB NOT NULL,
        PRIMARY KEY (packet_id, id)
      );
      CREATE TABLE IF NOT EXISTS active_packet (
        slot INTEGER PRIMARY KEY CHECK (slot = 1), packet_id TEXT NOT NULL REFERENCES packets(id)
      );
      CREATE TABLE IF NOT EXISTS review_events (
        id INTEGER PRIMARY KEY, packet_id TEXT NOT NULL REFERENCES packets(id), task_id TEXT NOT NULL,
        type TEXT NOT NULL, at TEXT NOT NULL, payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS review_events_packet ON review_events(packet_id, id);
    `);
  }

  close() { this.#db.close(); }

  #transaction<T>(operation: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #packet(id: string): PacketRow {
    const packet = this.#db.prepare('SELECT id, label, created_at AS createdAt, audit FROM packets WHERE id = ?').get(id);
    if (!packet) throw new WorkflowError(404, 'The packet was not found.');
    return packet as unknown as PacketRow;
  }

  #activate(id: string) {
    this.#db.prepare('INSERT INTO active_packet VALUES (1, ?) ON CONFLICT(slot) DO UPDATE SET packet_id = excluded.packet_id').run(id);
  }

  #activeId(): string | undefined {
    return this.#db.prepare('SELECT packet_id AS id FROM active_packet WHERE slot = 1').get()?.id as string | undefined;
  }

  #events(packetId: string): ReviewEvent[] {
    return this.#db.prepare('SELECT id, task_id AS taskId, type, at, payload FROM review_events WHERE packet_id = ? ORDER BY id').all(packetId)
      .map(({ payload, ...event }) => ({ ...event, ...JSON.parse(String(payload)) }) as ReviewEvent);
  }

  storePacket(audit: Audit, inputs: DocumentInput[], label: string) {
    if (inputs.length !== audit.documents.length) throw new WorkflowError(422, 'The parsed evidence does not match the supplied source.');
    for (const [index, source] of audit.documents.entries()) {
      const input = inputs[index]!;
      if (source.digest !== createHash('sha256').update(input.bytes).digest('hex') || input.filename !== source.filename) {
        throw new WorkflowError(422, 'The parsed evidence does not match the supplied source.');
      }
    }
    const sourceVersion = audit.documents.map(({ digest, filename }) => [digest, filename]);
    const fingerprint = createHash('sha256').update(JSON.stringify([workflowVersion, audit.model, sourceVersion, audit.tasks, audit.findings])).digest('hex');
    return this.#transaction(() => {
      const existing = this.#db.prepare('SELECT id FROM packets WHERE fingerprint = ?').get(fingerprint);
      if (existing) { this.#activate(String(existing.id)); return this.workspace(); }
      const id = randomUUID();
      this.#db.prepare('INSERT INTO packets VALUES (?, ?, ?, ?, ?)').run(id, fingerprint, label, new Date().toISOString(), JSON.stringify(audit));
      const insertSource = this.#db.prepare('INSERT INTO source_files VALUES (?, ?, ?, ?, ?)');
      for (const [index, source] of audit.documents.entries()) {
        insertSource.run(id, source.id, source.filename, source.format, inputs[index]!.bytes);
      }
      this.#activate(id);
      return this.workspace();
    });
  }

  open(id: string) {
    return this.#transaction(() => {
      this.#packet(id);
      this.#activate(id);
      return this.workspace();
    });
  }

  original(packetId: string, documentId: string) {
    const source = this.#db.prepare('SELECT filename, format, bytes FROM source_files WHERE packet_id = ? AND id = ?').get(packetId, documentId);
    if (!source) throw new WorkflowError(404, 'The original document was not found.');
    return source as unknown as { filename: string; format: string; bytes: Uint8Array };
  }

  workspace() {
    const packets = this.#db.prepare('SELECT id, label, created_at AS createdAt FROM packets ORDER BY created_at DESC, rowid DESC').all() as unknown as PacketSummary[];
    const id = this.#activeId();
    if (!id) return { packets, caregivers, active: null };
    const { audit: serialized, ...identity } = this.#packet(id);
    const audit: Audit = JSON.parse(serialized);
    const events = this.#events(id);
    const tasks = audit.tasks.map((task) => {
      let status: WorkflowStatus = task.status;
      let assignee: string | null = null;
      const history: ReviewEvent[] = [];
      const clarifications = new Map<string, ClarificationRecord>();
      for (const event of events) {
        if (event.taskId !== task.id) continue;
        history.push(event);
        if (event.type === 'approved' || event.type === 'assigned' || event.type === 'completed') status = event.type;
        if ((event.type === 'assigned' || event.type === 'reassigned') && event.caregiver) assignee = event.caregiver;
        if (event.clarification) clarifications.set(event.clarification.id, event.clarification);
      }
      return { ...task, workflowStatus: status, assignee, history, clarifications: [...clarifications.values()] };
    });
    return { packets, caregivers, active: { ...identity, ...audit, tasks } };
  }

  apply(packetId: string, taskId: string, input: unknown) {
    const parsed = actionSchema.safeParse(input);
    if (!parsed.success) throw new WorkflowError(400, 'The review action is invalid.');
    const change = parsed.data;
    return this.#transaction(() => {
      const { active } = this.workspace();
      if (!active || active.id !== packetId) throw new WorkflowError(409, 'This packet is no longer open. Reopen it before making changes.');
      const task = active.tasks.find(({ id }) => id === taskId);
      if (!task) throw new WorkflowError(404, 'The task was not found in this packet.');
      const decision = active.decisions.find((row) => row.taskId === task.id && row.evidenceValidity === 'supported');
      const event = (type: EventName, payload: { caregiver?: string; clarification?: ClarificationRecord } = {}) => {
        this.#db.prepare('INSERT INTO review_events(packet_id,task_id,type,at,payload) VALUES (?,?,?,?,?)')
          .run(packetId, taskId, type, new Date().toISOString(), JSON.stringify(payload));
      };
      const eligible = task.status === 'ready_for_review' && decision?.status === 'ready_for_review'
        && task.evidence.length > 0 && task.evidence.every((citation) => resolveEvidence(active.documents, citation))
        && !active.findings.some((finding) => finding.taskIds.includes(taskId));

      if (change.action === 'record_clarification') {
        if (task.status !== 'needs_clarification' || !decision) throw new WorkflowError(409, 'Only a task needing clarification can receive a clarification note.');
        const { action: _action, ...report } = change;
        const record = recordClarification(decision, { ...report, recordedBy: coordinator });
        if (Date.parse(record.receivedAt) > Date.now()) throw new WorkflowError(400, 'Use a clarification time that has already occurred.');
        if (!task.clarifications.some(({ id }) => id === record.id)) event('clarification_recorded', { clarification: record });
      } else if (change.action === 'review_clarification') {
        const record = task.clarifications.find(({ id }) => id === change.recordId);
        if (!record || task.status !== 'needs_clarification') throw new WorkflowError(409, 'There is no clarification to review for this task.');
        if (!record.reviews.length) event('clarification_reviewed', { clarification: appendClarificationReview(record, {
          reviewedBy: coordinator, reviewedAt: new Date().toISOString(), status: 'provenance_checked', note: change.note,
        }) });
      } else {
        if (!eligible) throw new WorkflowError(409, 'This task cannot enter the handoff. Review the original sources and clarification needs.');
        if (change.action === 'approve') {
          if (task.workflowStatus === 'ready_for_review') event('approved');
          else if (task.workflowStatus !== 'approved') throw new WorkflowError(409, 'This task has already moved past approval.');
        } else if (change.action === 'assign') {
          if (task.workflowStatus === 'approved') event('assigned', { caregiver: change.caregiver });
          else if (task.workflowStatus !== 'assigned' || task.assignee !== change.caregiver) throw new WorkflowError(409, 'Approve this task before assigning it.');
        } else if (change.action === 'reassign') {
          if (task.workflowStatus !== 'assigned' || !task.assignee) throw new WorkflowError(409, 'Only an assigned, unfinished task can be reassigned.');
          if (task.assignee !== change.caregiver) event('reassigned', { caregiver: change.caregiver });
        } else if (task.workflowStatus === 'assigned' && task.assignee) event('completed');
        else if (task.workflowStatus !== 'completed') throw new WorkflowError(409, 'Assign this task before marking it completed.');
      }
      return this.workspace();
    });
  }
}
