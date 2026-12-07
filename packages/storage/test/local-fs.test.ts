import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalFsStore } from '@devproof/storage';

let root = '';
let store: LocalFsStore;
const projectId = '11111111-1111-4111-8111-111111111111';

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'devproof-store-'));
  store = new LocalFsStore(root);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('local-fs artifact store', () => {
  it('stores bytes, reads them back and lists them by prefix', async () => {
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const stored = await store.put({
      data: png,
      originalName: 'shot.png',
      mimeType: 'image/png',
      projectId,
      kind: 'SCREENSHOT',
    });
    expect(stored.byteSize).toBe(png.byteLength);
    expect(await store.exists(stored.storageKey)).toBe(true);
    expect((await store.get(stored.storageKey)).equals(png)).toBe(true);

    const listed = await store.list(projectId);
    expect(listed.map((item) => item.storageKey)).toContain(stored.storageKey);
    expect(listed[0]!.byteSize).toBe(png.byteLength);
    expect(await store.list('no-such-project')).toEqual([]);
  });

  it('deletes an object so it no longer exists or lists', async () => {
    const stored = await store.put({
      data: Buffer.from('delete me'),
      originalName: 'note.txt',
      mimeType: 'text/plain',
      projectId,
      kind: 'OTHER',
    });
    await store.delete(stored.storageKey);
    expect(await store.exists(stored.storageKey)).toBe(false);
    const listed = await store.list(projectId);
    expect(listed.map((item) => item.storageKey)).not.toContain(stored.storageKey);
  });

  it('refuses a key that tries to leave the root', async () => {
    await expect(store.get('../../etc/passwd')).rejects.toThrow(/Invalid storage key/);
  });
});
