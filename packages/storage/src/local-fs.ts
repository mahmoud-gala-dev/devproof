import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isSecretPath } from '@devproof/security';
import {
  assertUploadAllowed,
  DEFAULT_MAX_BYTES,
  StorageRejectedError,
  type ArtifactStore,
  type PutInput,
  type PutResult,
  type StoredObject,
} from './types.js';

/**
 * Content-addressed store on the local filesystem: the SHA-256 of the bytes is the
 * address, so re-uploading identical content is free and cannot duplicate a file.
 * Keys are relative and validated, never taken from user input directly.
 */
export class LocalFsStore implements ArtifactStore {
  readonly driver = 'local-fs' as const;

  constructor(
    private readonly root: string,
    private readonly maxBytes = DEFAULT_MAX_BYTES,
  ) {}

  private keyFor(projectId: string, sha256: string): string {
    return path.posix.join(projectId, sha256.slice(0, 2), sha256);
  }

  private absolute(storageKey: string): string {
    const normalized = path.posix.normalize(storageKey);
    if (normalized.startsWith('..') || path.posix.isAbsolute(normalized)) {
      throw new StorageRejectedError('Invalid storage key');
    }
    return path.join(this.root, normalized);
  }

  async put(input: PutInput): Promise<PutResult> {
    assertUploadAllowed({ mimeType: input.mimeType, byteSize: input.data.byteLength }, this.maxBytes);
    if (isSecretPath(input.originalName)) {
      throw new StorageRejectedError('Refusing to store a file that looks like a secret');
    }
    const sha256 = createHash('sha256').update(input.data).digest('hex');
    const storageKey = this.keyFor(input.projectId, sha256);
    const target = this.absolute(storageKey);
    await mkdir(path.dirname(target), { recursive: true });
    try {
      await stat(target);
      // Already stored: content addressing makes this a no-op.
    } catch {
      await writeFile(target, input.data, { mode: 0o600 });
    }
    return { storageKey, sha256, byteSize: input.data.byteLength, mimeType: input.mimeType };
  }

  async get(storageKey: string): Promise<Buffer> {
    return readFile(this.absolute(storageKey));
  }

  async delete(storageKey: string): Promise<void> {
    await rm(this.absolute(storageKey), { force: true });
  }

  async list(prefix = ''): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
          continue;
        }
        const key = path.relative(this.root, full).split(path.sep).join('/');
        if (prefix && !key.startsWith(prefix)) continue;
        const info = await stat(full);
        out.push({ storageKey: key, byteSize: info.size, lastModified: info.mtime.toISOString() });
      }
    };
    await walk(this.root);
    return out;
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      await stat(this.absolute(storageKey));
      return true;
    } catch {
      return false;
    }
  }
}
