import type { ArtifactKind } from '@devproof/shared-types';

export interface PutInput {
  data: Buffer;
  originalName: string;
  mimeType: string;
  projectId: string;
  kind: ArtifactKind;
}

export interface PutResult {
  storageKey: string;
  sha256: string;
  byteSize: number;
  mimeType: string;
}

export interface StoredObject {
  storageKey: string;
  byteSize: number;
  lastModified: string;
}

export interface ArtifactStore {
  readonly driver: 'local-fs' | 's3';
  put(input: PutInput): Promise<PutResult>;
  get(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
  /** Every stored object, optionally limited to a key prefix. */
  list(prefix?: string): Promise<StoredObject[]>;
}

export class StorageLimitError extends Error {
  readonly code = 'PAYLOAD_TOO_LARGE';
  constructor(message: string) {
    super(message);
    this.name = 'StorageLimitError';
  }
}

export class StorageRejectedError extends Error {
  readonly code = 'UNSUPPORTED_MEDIA_TYPE';
  constructor(message: string) {
    super(message);
    this.name = 'StorageRejectedError';
  }
}

export class StorageNotConfiguredError extends Error {
  readonly code = 'INTERNAL_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'StorageNotConfiguredError';
  }
}

/** Upload policy shared by every driver so the rules cannot drift between them. */
export const DEFAULT_MAX_BYTES = 100 * 1024 * 1024;

export const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/', 'text/', 'application/pdf', 'application/json', 'application/zip'];

export function assertUploadAllowed(input: { mimeType: string; byteSize: number }, maxBytes = DEFAULT_MAX_BYTES): void {
  if (input.byteSize <= 0) throw new StorageRejectedError('Artifact is empty');
  if (input.byteSize > maxBytes) {
    throw new StorageLimitError(`Artifact exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
  }
  const allowed = ALLOWED_MIME_PREFIXES.some((prefix) => input.mimeType.startsWith(prefix));
  if (!allowed) throw new StorageRejectedError(`Content type ${input.mimeType} is not accepted`);
}
