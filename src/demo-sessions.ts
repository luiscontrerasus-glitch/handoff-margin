import { randomBytes } from 'node:crypto';
import type { DocumentInput } from './contracts.ts';
import type { SampleSeed } from './demo-explore.ts';
import type { extractContextPacket } from './research-v3/pipeline.ts';
import { WorkflowError, WorkflowStore } from './workflow.ts';

type SampleAudit = Awaited<ReturnType<typeof extractContextPacket>>;

export class DemoSessions {
  readonly #sessions = new Map<string, { store: WorkflowStore; expiresAt: number }>();
  readonly #sweeper: NodeJS.Timeout;
  readonly #cookieName: string;
  readonly origin: URL | null;
  readonly #documents: DocumentInput[];
  readonly #audit: SampleAudit;
  readonly #limit: number;
  readonly #lifetimeMs: number;

  constructor(
    origin: URL | null,
    documents: DocumentInput[],
    audit: SampleAudit,
    limit = 64,
    lifetimeMs = 30 * 60_000,
  ) {
    if (origin && (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`)) {
      throw new Error('Set the hosted demo origin to a bare HTTPS origin.');
    }
    this.origin = origin;
    this.#documents = documents;
    this.#audit = audit;
    this.#limit = limit;
    this.#lifetimeMs = lifetimeMs;
    this.#cookieName = origin ? '__Host-handoff-demo' : 'handoff-demo';
    this.#sweeper = setInterval(() => this.#prune(), 60_000).unref();
  }

  #prune() {
    const now = Date.now();
    for (const [token, session] of this.#sessions) {
      if (session.expiresAt > now) continue;
      this.#sessions.delete(token);
      session.store.close();
    }
  }

  get(cookie?: string) {
    this.#prune();
    const entries = (cookie ?? '').split(';').map((part) => part.trim())
      .filter((part) => part.startsWith(`${this.#cookieName}=`));
    if (entries.length !== 1) return undefined;
    return this.#sessions.get(entries[0]!.slice(this.#cookieName.length + 1))?.store;
  }

  start(cookie?: string, sample?: SampleSeed) {
    const existing = this.get(cookie);
    if (existing) {
      if (sample) existing.storePacket(sample.audit, sample.documents, sample.label);
      return { store: existing, cookie: undefined };
    }
    if (this.#sessions.size >= this.#limit) throw new WorkflowError(503, 'The demo is full. Try again after an open session expires.');
    const token = randomBytes(32).toString('base64url');
    const store = new WorkflowStore(':memory:');
    try {
      if (sample) store.storePacket(sample.audit, sample.documents, sample.label);
      else store.storePacket(this.#audit, this.#documents, 'Harbor Home demo');
    }
    catch (error) { store.close(); throw error; }
    this.#sessions.set(token, { store, expiresAt: Date.now() + this.#lifetimeMs });
    return { store, cookie: `${this.#cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.ceil(this.#lifetimeMs / 1000)}${this.origin ? '; Secure' : ''}` };
  }

  close() {
    clearInterval(this.#sweeper);
    for (const { store } of this.#sessions.values()) store.close();
    this.#sessions.clear();
  }
}
