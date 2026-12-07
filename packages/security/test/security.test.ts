import { mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertPasswordLength,
  createOpaqueToken,
  createPairingCode,
  hashPassword,
  hashToken,
  isSecretPath,
  normalizePairingCode,
  redactValue,
  resolveInsideRoot,
  sanitizeForClient,
  stripAbsolutePaths,
  verifyPassword,
  PathSecurityError,
} from '@devproof/security';

describe('password hashing', () => {
  it('verifies a correct password and rejects a wrong one', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true);
    expect(await verifyPassword('wrong horse battery staple', hash)).toBe(false);
  });

  it('produces a different hash for the same password (unique salt)', async () => {
    const [a, b] = await Promise.all([hashPassword('same-password-1234'), hashPassword('same-password-1234')]);
    expect(a).not.toBe(b);
    expect(await verifyPassword('same-password-1234', a)).toBe(true);
    expect(await verifyPassword('same-password-1234', b)).toBe(true);
  });

  it('rejects malformed stored hashes instead of throwing', async () => {
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('anything', 'scrypt$1$2$3$4$5')).toBe(false);
  });

  it('enforces the password length policy', () => {
    expect(() => assertPasswordLength('short')).toThrow(/at least 12/);
    expect(() => assertPasswordLength('x'.repeat(257))).toThrow(/at most 256/);
  });
});

describe('tokens', () => {
  it('creates opaque tokens and stores only hashes', () => {
    const token = createOpaqueToken();
    expect(token.length).toBeGreaterThan(30);
    expect(hashToken(token)).toHaveLength(64);
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(token)).toBe(hashToken(token));
  });

  it('creates pairing codes from an unambiguous alphabet', () => {
    const code = createPairingCode();
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
    expect(normalizePairingCode(' ab-cd ef12 ')).toBe('ABCDEF12');
  });
});

describe('path security', () => {
  it('resolves a path inside the authorized root', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dp-root-'));
    await writeFile(path.join(root, 'src.txt'), 'ok');
    await expect(resolveInsideRoot(root, 'src.txt')).resolves.toContain('src.txt');
  });

  it('rejects traversal, absolute paths and NUL bytes', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dp-root-'));
    await expect(resolveInsideRoot(root, '../secrets.txt')).rejects.toBeInstanceOf(PathSecurityError);
    await expect(resolveInsideRoot(root, 'nested/../../secrets.txt')).rejects.toBeInstanceOf(PathSecurityError);
    await expect(resolveInsideRoot(root, '/etc/passwd')).rejects.toBeInstanceOf(PathSecurityError);
    await expect(resolveInsideRoot(root, 'a\0b')).rejects.toBeInstanceOf(PathSecurityError);
  });

  it('rejects a symlink that escapes the root', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'dp-root-'));
    const outside = await mkdtemp(path.join(tmpdir(), 'dp-outside-'));
    await writeFile(path.join(outside, 'secret.txt'), 'secret');
    await symlink(outside, path.join(root, 'link'));
    await expect(resolveInsideRoot(root, 'link/secret.txt')).rejects.toBeInstanceOf(PathSecurityError);
  });

  it('flags secret files by name', () => {
    for (const name of ['.env', '.env.production', 'server.pem', 'id_rsa', '.npmrc', 'credentials.json']) {
      expect(isSecretPath(name)).toBe(true);
    }
    expect(isSecretPath('src/index.ts')).toBe(false);
    expect(isSecretPath('node_modules/react/index.js')).toBe(true);
  });
});

describe('output sanitisation', () => {
  it('redacts sensitive keys at any depth', () => {
    const redacted = redactValue({ user: { email: 'a@b.c', password: 'x' }, apiKey: 'k', nested: [{ token: 't' }] }) as Record<string, unknown>;
    expect(redacted.apiKey).toBe('[redacted]');
    expect((redacted.user as Record<string, unknown>).password).toBe('[redacted]');
    expect((redacted.nested as Array<Record<string, unknown>>)[0]!.token).toBe('[redacted]');
    expect((redacted.user as Record<string, unknown>).email).toBe('a@b.c');
  });

  it('strips absolute paths and token-like strings', () => {
    expect(stripAbsolutePaths('failed at C:\\Users\\mahmoud\\project\\src\\a.ts')).toBe('failed at [path]');
    expect(stripAbsolutePaths('open /home/sandbox/devproof/data/pg')).toBe('open [path]');
    expect(sanitizeForClient('key ghp_abcdefghij1234567890 leaked')).toContain('[redacted]');
  });
});
