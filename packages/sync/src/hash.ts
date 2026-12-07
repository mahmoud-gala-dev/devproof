import { createHash } from 'node:crypto';

const SHA256 = /^[0-9a-f]{64}$/;

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value);
}
