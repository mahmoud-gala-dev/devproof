import { describe, expect, it } from 'vitest';
import { OPERATION_POLICIES, policyFor, requiresHumanApproval, verifyApproval } from '@devproof/approvals';

const hash = (n: string): string => n.repeat(64).slice(0, 64);
const approved = { id: 'approval-1', status: 'APPROVED', contentHashes: [hash('a')], expiresAt: new Date(Date.now() + 3600_000).toISOString() };

describe('approval policy', () => {
  it('keeps publishing and source changes mandatory', () => {
    expect(OPERATION_POLICIES.PUBLISH_REPORT.level).toBe('MANDATORY');
    expect(OPERATION_POLICIES.MODIFY_SOURCE.level).toBe('MANDATORY');
    expect(OPERATION_POLICIES.RUN_TESTS.level).toBe('POLICY_CONTROLLED');
    expect(requiresHumanApproval('PUBLISH_VIDEO')).toBe(true);
  });

  it('treats an unknown operation as mandatory', () => {
    expect(policyFor('SOMETHING_NEW').level).toBe('MANDATORY');
    expect(requiresHumanApproval('SOMETHING_NEW')).toBe(true);
  });
});

describe('approval binding', () => {
  it('is valid only for the exact approved content', () => {
    expect(verifyApproval(approved, [hash('a')])).toEqual({ valid: true, approvalId: 'approval-1' });
  });

  it('is void when the content changed after approval', () => {
    const result = verifyApproval(approved, [hash('b')]);
    expect(result.valid).toBe(false);
    expect(result).toMatchObject({ reason: 'CONTENT_CHANGED' });
  });

  it('never treats expiry as approval', () => {
    const expired = { ...approved, expiresAt: new Date(Date.now() - 1000).toISOString() };
    expect(verifyApproval(expired, [hash('a')])).toMatchObject({ valid: false, reason: 'EXPIRED' });
  });

  it('is not valid before a decision', () => {
    expect(verifyApproval({ ...approved, status: 'PENDING' }, [hash('a')])).toMatchObject({ valid: false, reason: 'NOT_APPROVED' });
    expect(verifyApproval({ ...approved, status: 'REJECTED' }, [hash('a')])).toMatchObject({ valid: false, reason: 'NOT_APPROVED' });
  });

  it('refuses an approval that binds to nothing', () => {
    expect(verifyApproval({ ...approved, contentHashes: [] }, [hash('a')])).toMatchObject({ valid: false, reason: 'NO_HASHES' });
    expect(verifyApproval(null, [hash('a')])).toMatchObject({ valid: false, reason: 'NOT_FOUND' });
  });
});
