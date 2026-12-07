import { createHash } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  assertUploadAllowed,
  DEFAULT_MAX_BYTES,
  StorageNotConfiguredError,
  type ArtifactStore,
  type PutInput,
  type PutResult,
  type StoredObject,
} from './types.js';

/**
 * The narrow surface the store needs. Keeping it explicit means the store can be
 * exercised against any S3-compatible server (AWS, MinIO, another vendor) and a
 * test can substitute a client without touching the store.
 */
export interface S3ClientLike {
  putObject(input: { Bucket: string; Key: string; Body: Buffer; ContentType: string }): Promise<void>;
  getObject(input: { Bucket: string; Key: string }): Promise<Buffer>;
  deleteObject(input: { Bucket: string; Key: string }): Promise<void>;
  headObject(input: { Bucket: string; Key: string }): Promise<{ exists: boolean }>;
  listObjects(input: { Bucket: string; Prefix?: string }): Promise<StoredObject[]>;
}

/** The real client: the AWS SDK, pointed at AWS or at any S3-compatible endpoint. */
export class AwsS3Client implements S3ClientLike {
  private readonly client: S3Client;

  constructor(options: { region: string; endpoint?: string; credentials?: { accessKeyId: string; secretAccessKey: string } }) {
    this.client = new S3Client({
      region: options.region,
      endpoint: options.endpoint,
      // A custom endpoint (MinIO and friends) is addressed path-style.
      forcePathStyle: Boolean(options.endpoint),
      credentials: options.credentials,
    });
  }

  async putObject(input: { Bucket: string; Key: string; Body: Buffer; ContentType: string }): Promise<void> {
    await this.client.send(new PutObjectCommand(input));
  }

  async getObject(input: { Bucket: string; Key: string }): Promise<Buffer> {
    const result = await this.client.send(new GetObjectCommand(input));
    const body = result.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
    if (!body?.transformToByteArray) throw new Error('S3 returned no body');
    return Buffer.from(await body.transformToByteArray());
  }

  async deleteObject(input: { Bucket: string; Key: string }): Promise<void> {
    await this.client.send(new DeleteObjectCommand(input));
  }

  async headObject(input: { Bucket: string; Key: string }): Promise<{ exists: boolean }> {
    try {
      await this.client.send(new HeadObjectCommand(input));
      return { exists: true };
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404) return { exists: false };
      throw error;
    }
  }

  async listObjects(input: { Bucket: string; Prefix?: string }): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: input.Bucket, Prefix: input.Prefix, ContinuationToken: token }));
      for (const item of page.Contents ?? []) {
        if (!item.Key) continue;
        out.push({
          storageKey: item.Key,
          byteSize: item.Size ?? 0,
          lastModified: (item.LastModified ?? new Date(0)).toISOString(),
        });
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return out;
  }
}

export interface S3StoreOptions {
  bucket: string;
  region: string;
  /** Set for MinIO or another S3-compatible server; omit for AWS S3. */
  endpoint?: string;
  credentials?: { accessKeyId: string; secretAccessKey: string };
  client?: S3ClientLike;
  maxBytes?: number;
}

/**
 * Content-addressed object storage: the SHA-256 of the bytes is the key, so
 * re-uploading identical content is free and cannot duplicate an object. The key
 * layout matches the local store, so a bucket and a directory hold the same tree.
 */
export class S3Store implements ArtifactStore {
  readonly driver = 's3' as const;
  private client?: S3ClientLike;

  constructor(private readonly options: S3StoreOptions) {
    if (!options.bucket) {
      throw new StorageNotConfiguredError('STORAGE_DRIVER=s3 needs S3_BUCKET, and S3_ENDPOINT plus S3_ACCESS_KEY and S3_SECRET_KEY for a non-AWS server');
    }
  }

  private s3(): S3ClientLike {
    if (this.options.client) return this.options.client;
    if (!this.client) {
      this.client = new AwsS3Client({
        region: this.options.region,
        endpoint: this.options.endpoint,
        credentials: this.options.credentials,
      });
    }
    return this.client;
  }

  private key(projectId: string, sha256: string): string {
    return `${projectId}/${sha256.slice(0, 2)}/${sha256}`;
  }

  async put(input: PutInput): Promise<PutResult> {
    assertUploadAllowed(
      { mimeType: input.mimeType, byteSize: input.data.byteLength },
      this.options.maxBytes ?? DEFAULT_MAX_BYTES,
    );
    const sha256 = createHash('sha256').update(input.data).digest('hex');
    const storageKey = this.key(input.projectId, sha256);
    await this.s3().putObject({
      Bucket: this.options.bucket,
      Key: storageKey,
      Body: input.data,
      ContentType: input.mimeType,
    });
    return { storageKey, sha256, byteSize: input.data.byteLength, mimeType: input.mimeType };
  }

  async get(storageKey: string): Promise<Buffer> {
    return this.s3().getObject({ Bucket: this.options.bucket, Key: storageKey });
  }

  async delete(storageKey: string): Promise<void> {
    await this.s3().deleteObject({ Bucket: this.options.bucket, Key: storageKey });
  }

  async exists(storageKey: string): Promise<boolean> {
    const result = await this.s3().headObject({ Bucket: this.options.bucket, Key: storageKey });
    return result.exists;
  }

  async list(prefix = ''): Promise<StoredObject[]> {
    return this.s3().listObjects({ Bucket: this.options.bucket, Prefix: prefix || undefined });
  }
}
