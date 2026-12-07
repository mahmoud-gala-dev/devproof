import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const VERSION = 'v1';
const SALT = 'devproof-ai-provider-key';

export class MissingEncryptionKeyError extends Error {
  readonly code = 'AI_ENCRYPTION_KEY_MISSING';
  constructor() {
    super('AI_ENCRYPTION_KEY is not set, so a provider key cannot be stored safely');
    this.name = 'MissingEncryptionKeyError';
  }
}

function derive(secret: string): Buffer {
  return scryptSync(secret, SALT, 32);
}

/**
 * AES-256-GCM with a random IV per secret. The stored value carries its version
 * and parameters so a future upgrade can re-encrypt instead of losing keys.
 */
export function encryptSecret(plain: string, encryptionKey: string | null): string {
  if (!encryptionKey) throw new MissingEncryptionKeyError();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(encryptionKey), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

export function decryptSecret(stored: string, encryptionKey: string | null): string {
  if (!encryptionKey) throw new MissingEncryptionKeyError();
  const [version, ivB64, tagB64, dataB64] = stored.split(':');
  if (version !== VERSION || !ivB64 || !tagB64 || !dataB64) throw new Error('Stored provider key is not in a readable format');
  const decipher = createDecipheriv('aes-256-gcm', derive(encryptionKey), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}
