import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isSha256 } from './hash.js';

export type QueueEntryState = 'PENDING' | 'SENT' | 'FAILED' | 'SUPERSEDED';

/** One explicitly selected file waiting to reach the cloud. */
export interface QueueEntry {
  id: string;
  externalKey: string;
  kind: string;
  mimeType: string;
  originalName: string;
  sha256: string;
  byteSize: number;
  version: number;
  /** The local file the bytes come from. A folder is never a queue entry. */
  filePath: string;
  attempts: number;
  state: QueueEntryState;
  lastError: string | null;
  artifactId: string | null;
  enqueuedAt: string;
  lastAttemptAt: string | null;
}

export interface EnqueueInput {
  externalKey: string;
  kind: string;
  mimeType: string;
  originalName: string;
  sha256: string;
  byteSize: number;
  version: number;
  filePath: string;
}

export interface ProgressEvent {
  externalKey: string;
  state: 'SENDING' | 'SENT' | 'RETRYING' | 'FAILED';
  index: number;
  total: number;
  attempt: number;
  error?: string;
}

export interface QueueOptions {
  /** Append-only log file. Survives a restart, which is the whole point. */
  path: string;
  transport: (entry: QueueEntry) => Promise<{ artifactId: string }>;
  maxAttempts?: number;
  backoffMs?: (attempt: number) => number;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (event: ProgressEvent) => void;
  now?: () => Date;
}

/**
 * A durable upload queue for the local agent.
 *
 * Every state change is appended to a JSON-lines log and replayed on load, so a
 * laptop that loses the network or the process keeps its pending work. Retries
 * back off, duplicates are never queued twice, and a newer version of the same
 * item supersedes an older pending one instead of uploading both.
 */
export class OfflineQueue {
  constructor(private readonly options: QueueOptions) {}

  private now(): Date {
    return this.options.now ? this.options.now() : new Date();
  }

  private async append(entry: QueueEntry): Promise<void> {
    await mkdir(path.dirname(this.options.path), { recursive: true });
    await appendFile(this.options.path, `${JSON.stringify(entry)}\n`, 'utf8');
  }

  private async load(): Promise<QueueEntry[]> {
    let text = '';
    try {
      text = await readFile(this.options.path, 'utf8');
    } catch {
      return [];
    }
    const latest = new Map<string, QueueEntry>();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line) as QueueEntry;
        if (entry && entry.id) latest.set(entry.id, entry);
      } catch {
        // A half-written last line from a crash is skipped; the entry is still
        // queued because its earlier state line was complete.
      }
    }
    return [...latest.values()];
  }

  async enqueue(inputs: EnqueueInput[]): Promise<{ queued: number; skippedDuplicates: number; superseded: number }> {
    const current = await this.load();
    let queued = 0;
    let skippedDuplicates = 0;
    let superseded = 0;
    for (const input of inputs) {
      if (!isSha256(input.sha256)) throw new Error(`Item ${input.externalKey} has no valid sha256 and cannot be queued`);
      if (!input.externalKey) throw new Error('Every queued item needs a stable external key');
      if (!input.filePath) throw new Error(`Item ${input.externalKey} has no selected file`);
      const existing = current.filter((entry) => entry.externalKey === input.externalKey && entry.state !== 'SUPERSEDED');
      const duplicate = existing.find((entry) => entry.sha256 === input.sha256 && (entry.state === 'PENDING' || entry.state === 'SENT'));
      if (duplicate) {
        skippedDuplicates += 1;
        continue;
      }
      for (const entry of existing) {
        if (entry.state === 'PENDING' && entry.sha256 !== input.sha256) {
          const replacement: QueueEntry = { ...entry, state: 'SUPERSEDED', lastError: 'replaced by a newer version of the same item', lastAttemptAt: this.now().toISOString() };
          await this.append(replacement);
          superseded += 1;
        }
      }
      const entry: QueueEntry = {
        id: randomUUID(),
        externalKey: input.externalKey,
        kind: input.kind,
        mimeType: input.mimeType,
        originalName: input.originalName,
        sha256: input.sha256,
        byteSize: input.byteSize,
        version: input.version,
        filePath: input.filePath,
        attempts: 0,
        state: 'PENDING',
        lastError: null,
        artifactId: null,
        enqueuedAt: this.now().toISOString(),
        lastAttemptAt: null,
      };
      await this.append(entry);
      queued += 1;
    }
    return { queued, skippedDuplicates, superseded };
  }

  async entries(): Promise<QueueEntry[]> {
    return this.load();
  }

  async pending(): Promise<QueueEntry[]> {
    return (await this.load()).filter((entry) => entry.state === 'PENDING');
  }

  async failed(): Promise<QueueEntry[]> {
    return (await this.load()).filter((entry) => entry.state === 'FAILED');
  }

  /** Put every failed entry back in line, keeping the attempt count for the record. */
  async retryFailed(): Promise<number> {
    const failed = await this.failed();
    for (const entry of failed) {
      await this.append({ ...entry, state: 'PENDING', lastError: null });
    }
    return failed.length;
  }

  /** Try to deliver everything pending, retrying each entry with backoff. */
  async flush(): Promise<{ sent: number; failed: number; pending: number }> {
    const queue = await this.pending();
    const maxAttempts = this.options.maxAttempts ?? 4;
    const backoff = this.options.backoffMs ?? ((attempt: number) => Math.min(30_000, 250 * 2 ** attempt));
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    let sent = 0;
    let failed = 0;

    for (const [position, entry] of queue.entries()) {
      let attempts = entry.attempts;
      let delivered = false;
      while (!delivered) {
        attempts += 1;
        this.options.onProgress?.({ externalKey: entry.externalKey, state: 'SENDING', index: position + 1, total: queue.length, attempt: attempts });
        try {
          const result = await this.options.transport(entry);
          await this.append({
            ...entry,
            attempts,
            state: 'SENT',
            artifactId: result.artifactId,
            lastError: null,
            lastAttemptAt: this.now().toISOString(),
          });
          delivered = true;
          sent += 1;
          this.options.onProgress?.({ externalKey: entry.externalKey, state: 'SENT', index: position + 1, total: queue.length, attempt: attempts });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const exhausted = attempts >= maxAttempts;
          await this.append({
            ...entry,
            attempts,
            state: exhausted ? 'FAILED' : 'PENDING',
            lastError: message,
            lastAttemptAt: this.now().toISOString(),
          });
          if (exhausted) {
            failed += 1;
            this.options.onProgress?.({ externalKey: entry.externalKey, state: 'FAILED', index: position + 1, total: queue.length, attempt: attempts, error: message });
            break;
          }
          this.options.onProgress?.({ externalKey: entry.externalKey, state: 'RETRYING', index: position + 1, total: queue.length, attempt: attempts, error: message });
          await sleep(backoff(attempts));
        }
      }
    }
    return { sent, failed, pending: (await this.pending()).length };
  }
}
