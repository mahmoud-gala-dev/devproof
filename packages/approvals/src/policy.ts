import type { ApprovalOperation, RiskLevel } from '@devproof/shared-types';

export type PermissionLevel = 'AUTOMATIC' | 'POLICY_CONTROLLED' | 'MANDATORY';

export interface OperationPolicy {
  operation: ApprovalOperation;
  level: PermissionLevel;
  risk: RiskLevel;
  summary: string;
}

/**
 * The three permission levels from the spec, per operation. Anything not listed
 * here is treated as MANDATORY: an unknown operation never runs unattended.
 */
export const OPERATION_POLICIES: Record<ApprovalOperation, OperationPolicy> = {
  RUN_TESTS: { operation: 'RUN_TESTS', level: 'POLICY_CONTROLLED', risk: 'LOW', summary: 'Run the test suites against an authorized folder' },
  RECORD_DEMO: { operation: 'RECORD_DEMO', level: 'POLICY_CONTROLLED', risk: 'LOW', summary: 'Record a demo video of a running app' },
  UPLOAD_ARTIFACT: { operation: 'UPLOAD_ARTIFACT', level: 'POLICY_CONTROLLED', risk: 'MEDIUM', summary: 'Upload a captured artifact into the product' },
  GENERATE_AI_CONTENT: { operation: 'GENERATE_AI_CONTENT', level: 'POLICY_CONTROLLED', risk: 'MEDIUM', summary: 'Draft AI generated content' },
  PUBLISH_REPORT: { operation: 'PUBLISH_REPORT', level: 'MANDATORY', risk: 'HIGH', summary: 'Publish a report to a client' },
  PUBLISH_VIDEO: { operation: 'PUBLISH_VIDEO', level: 'MANDATORY', risk: 'HIGH', summary: 'Publish a video to a client' },
  SHARE_DOCUMENTATION: { operation: 'SHARE_DOCUMENTATION', level: 'MANDATORY', risk: 'HIGH', summary: 'Share private documentation outside the organization' },
  MODIFY_SOURCE: { operation: 'MODIFY_SOURCE', level: 'MANDATORY', risk: 'HIGH', summary: 'Change project source code' },
  DELETE_FILES: { operation: 'DELETE_FILES', level: 'MANDATORY', risk: 'HIGH', summary: 'Delete project files' },
  CHANGE_CONFIGURATION: { operation: 'CHANGE_CONFIGURATION', level: 'MANDATORY', risk: 'HIGH', summary: 'Change project or platform configuration' },
  PUBLISH_TOUR: { operation: 'PUBLISH_TOUR', level: 'MANDATORY', risk: 'HIGH', summary: 'Publish an interactive tour to a client portal' },
};

export function policyFor(operation: string): OperationPolicy {
  const known = OPERATION_POLICIES[operation as ApprovalOperation];
  if (known) return known;
  return {
    operation: operation as ApprovalOperation,
    level: 'MANDATORY',
    risk: 'HIGH',
    summary: 'Unknown operation: treated as mandatory approval',
  };
}

export function requiresHumanApproval(operation: string): boolean {
  return policyFor(operation).level !== 'AUTOMATIC';
}
