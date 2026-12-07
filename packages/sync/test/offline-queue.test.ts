import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OfflineQueue, sha256Hex, type ProgressEvent, type QueueEntry } from '../src/index.js';

let dir = '';
let queuePath = '';
let filePath = '';

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'devproof-sync-'));
  queuePath = path.join(dir, 'queue.jsonl');
  filePath = path.join(dir, 'shot.png');
  await writeFile(filePath, 'screenshot-bytes');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const input = (overrides: Partial<{ externalKey: string; sha256: string; version: number; filePath: string }> = {}) => ({
  externalKey: 'shot-home',
  kind: 'SCREENSHOT',
  mimeType: 'image/png',
  originalName: 'shot.png',
  sha256: sha256Hex('screenshot-bytes'),
  byteSize: 16,
  version: 1,
  filePath,
  ...overrides,
});

describe('OfflineQueue', () => {
  it('keeps items queued while the network is down and sends them when it returns', async () => {
    let online = false;
    const sent: QueueEntry[] = [];
    const queue = new OfflineQueue({
      path: queuePath,
      maxAttempts: 3,
      sleep: async () => {},
      transport: async (entry) => {
        if (!online) throw new Error('ENETUNREACH');
        sent.push(entry);
        return { artifactId: 'artifact-1' };
      },
    });

    const enqueued = await queue.enqueue([input()]);
    expect(enqueued.queued).toBe(1);
    const offlineFlush = await queue.flush();
    expect(offlineFlush.sent).toBe(0);
    expect(offlineFlush.failed).toBe(1);
    expect((await queue.failed())[0]!.lastError).toBe('ENETUNREACH');

    online = true;
    expect(await queue.retryFailed()).toBe(1);
    const recovered = await queue.flush();
    expect(recovered.sent).toBe(1);
    expect(recovered.pending).toBe(0);
    expect(sent[0]!.externalKey).toBe('shot-home');
    expect((await queue.entries()).find((entry) => entry.state === 'SENT')?.artifactId).toBe('artifact-1');
  });

  it('retries inside one flush before giving up, and reports every attempt', async () => {
    let attempts = 0;
    const events: ProgressEvent[] = [];
    const queue = new OfflineQueue({
      path: queuePath,
      maxAttempts: 3,
      sleep: async () => {},
      onProgress: (event) => events.push(event),
      transport: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('ECONNRESET');
        return { artifactId: 'artifact-2' };
      },
    });
    await queue.enqueue([input()]);
    const result = await queue.flush();
    expect(result.sent).toBe(1);
    expect(attempts).toBe(3);
    expect(events.map((event) => event.state)).toEqual(['SENDING', 'RETRYING', 'SENDING', 'RETRYING', 'SENDING', 'SENT']);
  });

  it('never queues the same content twice', async () => {
    const queue = new OfflineQueue({ path: queuePath, transport: async () => ({ artifactId: 'x' }) });
    const first = await queue.enqueue([input()]);
    const second = await queue.enqueue([input()]);
    expect(first.queued).toBe(1);
    expect(second.queued).toBe(0);
    expect(second.skippedDuplicates).toBe(1);
    expect((await queue.pending()).length).toBe(1);
  });

  it('supersedes an older pending version of the same item instead of uploading both', async () => {
    const queue = new OfflineQueue({ path: queuePath, transport: async () => ({ artifactId: 'x' }) });
    await queue.enqueue([input()]);
    const second = await queue.enqueue([input({ sha256: sha256Hex('newer-bytes'), version: 2 })]);
    expect(second.queued).toBe(1);
    expect(second.superseded).toBe(1);
    const pending = await queue.pending();
    expect(pending.length).toBe(1);
    expect(pending[0]!.version).toBe(2);
  });

  it('survives a restart: a new instance sees the pending work', async () => {
    const first = new OfflineQueue({ path: queuePath, transport: async () => ({ artifactId: 'x' }) });
    await first.enqueue([input()]);
    const restarted = new OfflineQueue({ path: queuePath, transport: async () => ({ artifactId: 'y' }) });
    expect((await restarted.pending()).length).toBe(1);
    expect((await restarted.flush()).sent).toBe(1);
  });

  it('refuses an item with no verifiable hash', async () => {
    const queue = new OfflineQueue({ path: queuePath, transport: async () => ({ artifactId: 'x' }) });
    await expect(queue.enqueue([input({ sha256: 'nope' })])).rejects.toThrow(/sha256/);
  });
});
