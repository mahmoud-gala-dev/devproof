/**
 * What a client portal is allowed to show, and when.
 *
 * These rules are pure so they can be tested without a database, and the API
 * asks them before it serves a single byte.
 */

/** Kinds a client may see. Logs and anything unclassified are never in this list. */
export const CLIENT_VISIBLE_KINDS = ['SCREENSHOT', 'VIDEO', 'DOCUMENT', 'REPORT'] as const;
export type ClientVisibleKind = (typeof CLIENT_VISIBLE_KINDS)[number];

/** Kinds that must never reach a client, whatever is asked for. */
export const NEVER_CLIENT_VISIBLE_KINDS = ['LOG', 'OTHER'] as const;

export type PortalState = 'DRAFT' | 'PUBLISHED' | 'EXPIRED' | 'REVOKED';
export type AccessState = 'VALID' | 'EXPIRED' | 'REVOKED';

export type DenialReason =
  | 'NOT_PUBLISHED'
  | 'PORTAL_EXPIRED'
  | 'PORTAL_REVOKED'
  | 'ACCESS_UNKNOWN'
  | 'ACCESS_EXPIRED'
  | 'ACCESS_REVOKED'
  | 'PASSWORD_REQUIRED'
  | 'PASSWORD_INVALID'
  | 'ARTIFACT_NOT_PUBLISHED';

export interface PortalTiming {
  publishedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface AccessTiming {
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export function portalState(portal: PortalTiming, now: Date): PortalState {
  if (portal.revokedAt) return 'REVOKED';
  if (portal.expiresAt && portal.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  if (!portal.publishedAt) return 'DRAFT';
  return 'PUBLISHED';
}

export function accessState(access: AccessTiming, now: Date): AccessState {
  if (access.revokedAt) return 'REVOKED';
  if (access.expiresAt && access.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'VALID';
}

export function isClientVisibleKind(kind: string): kind is ClientVisibleKind {
  return (CLIENT_VISIBLE_KINDS as readonly string[]).includes(kind);
}

/** Where a file appears in the client-facing page. */
export function sectionForKind(kind: string): 'screenshots' | 'videos' | 'documentation' | 'reports' | null {
  switch (kind) {
    case 'SCREENSHOT':
      return 'screenshots';
    case 'VIDEO':
      return 'videos';
    case 'DOCUMENT':
      return 'documentation';
    case 'REPORT':
      return 'reports';
    default:
      return null;
  }
}

export type AccessDecision = { ok: true } | { ok: false; reason: DenialReason };

/**
 * Decide whether this access may read this portal right now. Revocation and
 * expiry are checked on every request, never cached.
 */
export function decideAccess(input: {
  portal: PortalTiming & { passwordHash: string | null };
  access: AccessTiming | null;
  now: Date;
  passwordSatisfied: boolean;
}): AccessDecision {
  const state = portalState(input.portal, input.now);
  if (state === 'REVOKED') return { ok: false, reason: 'PORTAL_REVOKED' };
  if (state === 'EXPIRED') return { ok: false, reason: 'PORTAL_EXPIRED' };
  if (state === 'DRAFT') return { ok: false, reason: 'NOT_PUBLISHED' };
  if (!input.access) return { ok: false, reason: 'ACCESS_UNKNOWN' };
  const access = accessState(input.access, input.now);
  if (access === 'REVOKED') return { ok: false, reason: 'ACCESS_REVOKED' };
  if (access === 'EXPIRED') return { ok: false, reason: 'ACCESS_EXPIRED' };
  if (input.portal.passwordHash && !input.passwordSatisfied) return { ok: false, reason: 'PASSWORD_REQUIRED' };
  return { ok: true };
}
