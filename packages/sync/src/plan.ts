import { isSha256 } from './hash.js';
import { SYNC_ACTIONS, type CloudArtifactState, type LocalManifestEntry, type SyncAction, type SyncPlan, type SyncPlanItem } from './types.js';

export class SyncValidationError extends Error {
  readonly code = 'SYNC_INVALID_MANIFEST';
  constructor(message: string) {
    super(message);
    this.name = 'SyncValidationError';
  }
}

/**
 * Reject a manifest that cannot be verified. Nothing is uploaded from a folder
 * scan, so every entry must name itself and carry the hash of its bytes.
 */
export function validateManifest(entries: LocalManifestEntry[]): void {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.externalKey || entry.externalKey.trim().length === 0) {
      throw new SyncValidationError('Every item needs a stable external key');
    }
    if (!isSha256(entry.sha256)) {
      throw new SyncValidationError(`Item ${entry.externalKey} has no valid sha256; content cannot be verified`);
    }
    if (!Number.isInteger(entry.byteSize) || entry.byteSize <= 0) {
      throw new SyncValidationError(`Item ${entry.externalKey} has an invalid size`);
    }
    if (!Number.isInteger(entry.version) || entry.version < 1) {
      throw new SyncValidationError(`Item ${entry.externalKey} has an invalid version`);
    }
    if (seen.has(entry.externalKey)) {
      throw new SyncValidationError(`Item ${entry.externalKey} appears twice in the same selection`);
    }
    seen.add(entry.externalKey);
  }
}

/**
 * Decide what happens to each selected item.
 *
 * Rules, in order:
 *  - identical bytes already stored -> SKIP_DUPLICATE (never upload twice)
 *  - unknown to the cloud -> UPLOAD
 *  - same key, same hash -> UNCHANGED
 *  - local version higher -> UPLOAD
 *  - cloud version higher -> DOWNLOAD (the cloud is never overwritten silently)
 *  - same version, different content -> CONFLICT, which needs a human decision
 */
export function planSync(
  local: LocalManifestEntry[],
  cloud: CloudArtifactState[],
  options: { allowDownload?: boolean } = {},
): SyncPlan {
  validateManifest(local);
  const byKey = new Map(cloud.filter((item) => item.externalKey).map((item) => [item.externalKey as string, item]));
  const byHash = new Map(cloud.map((item) => [item.sha256, item]));
  const items: SyncPlanItem[] = [];

  for (const entry of local) {
    const current = byKey.get(entry.externalKey);
    if (current && current.sha256 === entry.sha256) {
      items.push({ externalKey: entry.externalKey, action: 'UNCHANGED', reason: 'cloud copy has the same content', artifactId: current.id });
      continue;
    }

    // The same bytes under a different key are still the same bytes: never upload
    // them a second time.
    const sameHash = byHash.get(entry.sha256);
    if (sameHash) {
      items.push({
        externalKey: entry.externalKey,
        action: 'SKIP_DUPLICATE',
        reason: `identical bytes are already stored as artifact ${sameHash.id}`,
        artifactId: sameHash.id,
      });
      continue;
    }

    if (!current) {
      items.push({ externalKey: entry.externalKey, action: 'UPLOAD', reason: 'not stored in the cloud yet' });
      continue;
    }
    if (entry.version > current.version) {
      items.push({ externalKey: entry.externalKey, action: 'UPLOAD', reason: `local version ${entry.version} is newer than cloud version ${current.version}`, artifactId: current.id });
      continue;
    }
    if (entry.version < current.version) {
      const conflict = { localHash: entry.sha256, cloudHash: current.sha256, localVersion: entry.version, cloudVersion: current.version };
      items.push(
        options.allowDownload
          ? { externalKey: entry.externalKey, action: 'DOWNLOAD', reason: `cloud version ${current.version} is newer than local version ${entry.version}`, artifactId: current.id, conflict }
          : { externalKey: entry.externalKey, action: 'CONFLICT', reason: `cloud version ${current.version} is newer than local version ${entry.version}; the cloud copy is never overwritten automatically`, artifactId: current.id, conflict },
      );
      continue;
    }
    items.push({
      externalKey: entry.externalKey,
      action: 'CONFLICT',
      reason: `both copies are version ${entry.version} but hold different content; resolve it explicitly`,
      artifactId: current.id,
      conflict: { localHash: entry.sha256, cloudHash: current.sha256, localVersion: entry.version, cloudVersion: current.version },
    });
  }

  const counts = Object.fromEntries(SYNC_ACTIONS.map((action) => [action, 0])) as Record<SyncAction, number>;
  for (const item of items) counts[item.action] += 1;
  return { items, counts };
}
