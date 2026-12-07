import { describe, expect, it } from 'vitest';
import { planSync, SyncValidationError, sha256Hex, type CloudArtifactState, type LocalManifestEntry } from '../src/index.js';

const hash = (text: string) => sha256Hex(text);

function local(overrides: Partial<LocalManifestEntry> = {}): LocalManifestEntry {
  return { externalKey: 'shot-home', kind: 'SCREENSHOT', sha256: hash('a'), byteSize: 10, version: 1, updatedAt: '2026-01-01T00:00:00.000Z', ...overrides };
}
function cloud(overrides: Partial<CloudArtifactState> = {}): CloudArtifactState {
  return { id: '11111111-1111-4111-8111-111111111111', externalKey: 'shot-home', sha256: hash('a'), byteSize: 10, version: 1, updatedAt: '2026-01-01T00:00:00.000Z', ...overrides };
}

describe('planSync', () => {
  it('uploads an item the cloud has never seen', () => {
    const plan = planSync([local()], []);
    expect(plan.items[0]!.action).toBe('UPLOAD');
    expect(plan.counts.UPLOAD).toBe(1);
  });

  it('never uploads bytes that are already stored under another key', () => {
    const plan = planSync([local({ externalKey: 'renamed-shot' })], [cloud({ externalKey: 'shot-home' })]);
    expect(plan.items[0]!.action).toBe('SKIP_DUPLICATE');
    expect(plan.items[0]!.artifactId).toBe(cloud().id);
  });

  it('reports unchanged when both sides hold the same content', () => {
    const plan = planSync([local()], [cloud()]);
    expect(plan.items[0]!.action).toBe('UNCHANGED');
  });

  it('uploads when the local copy is a newer version', () => {
    const plan = planSync([local({ sha256: hash('b'), version: 2 })], [cloud()]);
    expect(plan.items[0]!.action).toBe('UPLOAD');
    expect(plan.items[0]!.reason).toContain('newer');
  });

  it('downloads when the cloud copy is newer instead of overwriting it', () => {
    const plan = planSync([local({ sha256: hash('b'), version: 1 })], [cloud({ sha256: hash('c'), version: 3 })], { allowDownload: true });
    expect(plan.items[0]!.action).toBe('DOWNLOAD');
    expect(plan.items[0]!.conflict).toEqual({ localHash: hash('b'), cloudHash: hash('c'), localVersion: 1, cloudVersion: 3 });
  });

  it('raises a conflict when both copies are the same version with different content', () => {
    const plan = planSync([local({ sha256: hash('b') })], [cloud({ sha256: hash('c') })]);
    expect(plan.items[0]!.action).toBe('CONFLICT');
    expect(plan.items[0]!.conflict?.cloudHash).toBe(hash('c'));
  });

  it('refuses a manifest item without a verifiable hash', () => {
    expect(() => planSync([local({ sha256: 'not-a-hash' })], [])).toThrow(SyncValidationError);
  });

  it('refuses the same item twice in one selection', () => {
    expect(() => planSync([local(), local({ sha256: hash('z') })], [])).toThrow(/appears twice/);
  });

  it('counts every action it decided', () => {
    const plan = planSync(
      [local({ externalKey: 'a', sha256: hash('1') }), local({ externalKey: 'b', sha256: hash('2') }), local({ externalKey: 'c', sha256: hash('3') })],
      [cloud({ externalKey: 'b', sha256: hash('2') }), cloud({ id: '22222222-2222-4222-8222-222222222222', externalKey: 'cloud-copy', sha256: hash('3') })],
    );
    expect(plan.counts.UPLOAD).toBe(1);
    expect(plan.counts.UNCHANGED).toBe(1);
    expect(plan.counts.SKIP_DUPLICATE).toBe(1);
  });
});
