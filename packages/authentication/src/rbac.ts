import type { Role } from '@devproof/shared-types';

export const CAPABILITIES = [
  'org:manage',
  'members:manage',
  'projects:read',
  'projects:write',
  'projects:delete',
  'clients:read',
  'clients:write',
  'clients:delete',
  'activity:read',
  'agents:manage',
  'settings:write',
  'tours:read',
  'tours:write',
  'tours:publish',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const ALL: readonly Capability[] = CAPABILITIES;

const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  OWNER: ALL,
  ADMIN: ALL,
  DEVELOPER: [
    'projects:read',
    'projects:write',
    'clients:read',
    'clients:write',
    'activity:read',
    'agents:manage',
    'tours:read',
    'tours:write',
  ],
  REVIEWER: ['projects:read', 'clients:read', 'activity:read', 'tours:read'],
  CLIENT: ['projects:read', 'tours:read'],
};

export function capabilitiesFor(role: Role): readonly Capability[] {
  return ROLE_CAPABILITIES[role] ?? [];
}

export function can(role: Role, capability: Capability): boolean {
  return capabilitiesFor(role).includes(capability);
}

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';
  constructor(message = 'You do not have permission to perform this action') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export function assertCan(role: Role, capability: Capability): void {
  if (!can(role, capability)) throw new ForbiddenError();
}
