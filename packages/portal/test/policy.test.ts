import { describe, expect, it } from 'vitest';
import { accessState, decideAccess, isClientVisibleKind, portalState, sectionForKind } from '../src/index.js';

const now = new Date('2026-06-01T12:00:00.000Z');
const future = new Date('2026-07-01T12:00:00.000Z');
const past = new Date('2026-05-01T12:00:00.000Z');

const portal = (overrides: Partial<{ publishedAt: Date | null; expiresAt: Date | null; revokedAt: Date | null; passwordHash: string | null }> = {}) => ({
  publishedAt: past,
  expiresAt: null,
  revokedAt: null,
  passwordHash: null,
  ...overrides,
});

describe('portal policy', () => {
  it('calls an unpublished portal a draft', () => {
    expect(portalState(portal({ publishedAt: null }), now)).toBe('DRAFT');
  });

  it('expires a portal when its expiry passes', () => {
    expect(portalState(portal({ expiresAt: past }), now)).toBe('EXPIRED');
  });

  it('treats revocation as final even before the expiry date', () => {
    expect(portalState(portal({ expiresAt: future, revokedAt: past }), now)).toBe('REVOKED');
  });

  it('expires a link on its own schedule', () => {
    expect(accessState({ expiresAt: past, revokedAt: null }, now)).toBe('EXPIRED');
    expect(accessState({ expiresAt: future, revokedAt: null }, now)).toBe('VALID');
    expect(accessState({ expiresAt: future, revokedAt: past }, now)).toBe('REVOKED');
  });

  it('lets a valid link into a published portal', () => {
    expect(decideAccess({ portal: portal(), access: { expiresAt: null, revokedAt: null }, now, passwordSatisfied: true })).toEqual({ ok: true });
  });

  it('refuses an unknown link', () => {
    expect(decideAccess({ portal: portal(), access: null, now, passwordSatisfied: true })).toEqual({ ok: false, reason: 'ACCESS_UNKNOWN' });
  });

  it('refuses a revoked portal and a revoked link separately', () => {
    expect(decideAccess({ portal: portal({ revokedAt: past }), access: { expiresAt: null, revokedAt: null }, now, passwordSatisfied: true })).toEqual({ ok: false, reason: 'PORTAL_REVOKED' });
    expect(decideAccess({ portal: portal(), access: { expiresAt: null, revokedAt: past }, now, passwordSatisfied: true })).toEqual({ ok: false, reason: 'ACCESS_REVOKED' });
  });

  it('refuses an expired portal and an expired link', () => {
    expect(decideAccess({ portal: portal({ expiresAt: past }), access: { expiresAt: null, revokedAt: null }, now, passwordSatisfied: true })).toEqual({ ok: false, reason: 'PORTAL_EXPIRED' });
    expect(decideAccess({ portal: portal(), access: { expiresAt: past, revokedAt: null }, now, passwordSatisfied: true })).toEqual({ ok: false, reason: 'ACCESS_EXPIRED' });
  });

  it('requires the password before anything is served', () => {
    expect(decideAccess({ portal: portal({ passwordHash: 'scrypt$x' }), access: { expiresAt: null, revokedAt: null }, now, passwordSatisfied: false })).toEqual({ ok: false, reason: 'PASSWORD_REQUIRED' });
    expect(decideAccess({ portal: portal({ passwordHash: 'scrypt$x' }), access: { expiresAt: null, revokedAt: null }, now, passwordSatisfied: true })).toEqual({ ok: true });
  });

  it('never treats logs or unclassified files as client-visible', () => {
    expect(isClientVisibleKind('LOG')).toBe(false);
    expect(isClientVisibleKind('OTHER')).toBe(false);
    expect(isClientVisibleKind('SCREENSHOT')).toBe(true);
    expect(sectionForKind('LOG')).toBeNull();
    expect(sectionForKind('VIDEO')).toBe('videos');
  });
});
