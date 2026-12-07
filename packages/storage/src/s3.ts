import { createHash } from 'node:crypto';
import {
  assertUploadAllowed,
  DEFAULT_MAX_BYTES,
  StorageNotConfiguredError,
  type ArtifactStore,
  type PutInput,
  type PutResult,
} from './types.js';

/**
 * S3-compatible driver seam for cloud mode.
 *
 * The class exists now so callers depend on the `ArtifactStore` interface rather
 * than on the filesystem. It takes an injected client instead of importing an SDK:
 * the concrete client (AWS SDK or an S3-compatible one) arrives in Part 2 together
 * with a real bucket, and no caller changes.
 *
 * Status: written, not executed. There is no object storage in this environment.
 */
export interface S3ClientLike {
  putObject(input: { Bucket: string; Key: string; Body: Buffer; ContentType: string }): Promise<void>;
  getObject(input: { Bucket: string; Key: string }): Promise<Buffer>;
  deleteObject(input: { Bucket: string; Key: string }): Promise<void>;
  headObject(input: { Bucket: string; Key: string }): Promise<{ exists: boolean }>;
}

export interface S3StoreOptions {
  bucket: string;
  region: string;
  client?: S3ClientLike;
  maxBytes?: number;
}

export class S3Store implements ArtifactStore {
  readonly driver = 's3' as const;

  constructor(private readonly options: S3StoreOptions) {}

  private requireClient(): S3ClientLike {
    if (!this.options.client) {
      throw new StorageNotConfiguredError(
        'S3 storage is not configured. Supply an S3 client in Part 2 cloud setup.',
      );
    }
    return this.options.client;
  }

  private key(projectId: string, sha256: string): string {
    return `${projectId}/${sha256.slice(0, 2)}/${sha256}`;
  }

  async put(input: PutInput): Promise<PutResult> {
    const client = this.requireClient();
    assertUploadAllowed(
      { mimeType: input.mimeType, byteSize: input.data.byteLength },
      this.options.maxBytes ?? DEFAULT_MAX_BYTES,
    );
    const sha256 = createHash('sha256').update(input.data).digest('hex');
    const storageKey = this.key(input.projectId, sha256);
    await client.putObject({
      Bucket: this.options.bucket,
      Key: storageKey,
      Body: input.data,
      ContentType: input.mimeType,
    });
    return { storageKey, sha256, byteSize: input.data.byteLength, mimeType: input.mimeType };
  }

  async get(storageKey: string): Promise<Buffer> {
    return this.requireClient().getObject({ Bucket: this.options.bucket, Key: storageKey });
  }

  async delete(storageKey: string): Promise<void> {
    await this.requireClient().deleteObject({ Bucket: this.options.bucket, Key: storageKey });
  }

  async exists(storageKey: string): Promise<boolean> {
    const result = await this.requireClient().headObject({ Bucket: this.options.bucket, Key: storageKey });
    return result.exists;
  }
}
