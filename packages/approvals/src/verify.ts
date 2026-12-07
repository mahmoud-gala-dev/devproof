export type VerifyOutcome =
  | { valid: true; approvalId: string }
  | { valid: false; reason: 'NOT_FOUND' | 'NOT_APPROVED' | 'EXPIRED' | 'CONTENT_CHANGED' | 'NO_HASHES'; detail: string };

export interface ApprovalSnapshot {
  id: string;
  status: string;
  contentHashes: string[];
  expiresAt: string;
}

/**
 * The binding rule, kept pure so it can be tested exhaustively: an approval covers
 * exact content, only while it is approved and unexpired. A changed hash voids it,
 * and an expiry is never treated as consent.
 */
export function verifyApproval(approval: ApprovalSnapshot | null, currentHashes: string[], now: Date = new Date()): VerifyOutcome {
  if (!approval) return { valid: false, reason: 'NOT_FOUND', detail: 'no approval with that id' };
  if (approval.contentHashes.length === 0) {
    return { valid: false, reason: 'NO_HASHES', detail: 'the approval records no content hash, so it cannot bind to anything' };
  }
  if (approval.status !== 'APPROVED') return { valid: false, reason: 'NOT_APPROVED', detail: `approval status is ${approval.status}` };
  if (new Date(approval.expiresAt).getTime() <= now.getTime()) return { valid: false, reason: 'EXPIRED', detail: 'approval expired' };
  const approved = new Set(approval.contentHashes);
  const missing = currentHashes.filter((hash) => !approved.has(hash));
  if (missing.length > 0) return { valid: false, reason: 'CONTENT_CHANGED', detail: 'the content changed after approval, so the approval is void' };
  return { valid: true, approvalId: approval.id };
}
