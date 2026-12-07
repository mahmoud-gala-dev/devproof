import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { memberships, organizations, sessions, users } from '@devproof/database';
import { createOpaqueToken, hashToken } from '@devproof/security';
import type { Role } from '@devproof/shared-types';

export interface AuthContext {
  sessionId: string;
  userId: string;
  organizationId: string;
  organizationName: string;
  email: string;
  name: string;
  role: Role;
  expiresAt: Date;
}

export interface CreatedSession {
  token: string;
  sessionId: string;
  expiresAt: Date;
}

export interface SessionOptions {
  ttlHours: number;
}

/**
 * Opaque session tokens: the raw value is returned once, only its SHA-256 hash is
 * stored. Every request re-reads the membership so a role change takes effect
 * immediately instead of waiting for the token to expire.
 */
export class SessionService {
  constructor(
    private readonly db: Database,
    private readonly options: SessionOptions,
  ) {}

  async create(input: {
    userId: string;
    organizationId: string;
    userAgent?: string | null;
  }): Promise<CreatedSession> {
    const token = createOpaqueToken(32);
    const expiresAt = new Date(Date.now() + this.options.ttlHours * 3600 * 1000);
    const [row] = await this.db
      .insert(sessions)
      .values({
        userId: input.userId,
        organizationId: input.organizationId,
        tokenHash: hashToken(token),
        userAgent: input.userAgent?.slice(0, 300) ?? null,
        expiresAt,
      })
      .returning({ id: sessions.id });
    if (!row) throw new Error('failed to create session');
    return { token, sessionId: row.id, expiresAt };
  }

  async resolve(token: string): Promise<AuthContext | null> {
    if (!token || token.length < 20) return null;
    const rows = await this.db
      .select({
        sessionId: sessions.id,
        expiresAt: sessions.expiresAt,
        userId: users.id,
        email: users.email,
        name: users.name,
        isActive: users.isActive,
        deletedAt: users.deletedAt,
        organizationId: organizations.id,
        organizationName: organizations.name,
        role: memberships.role,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .innerJoin(organizations, eq(organizations.id, sessions.organizationId))
      .innerJoin(
        memberships,
        and(eq(memberships.userId, users.id), eq(memberships.organizationId, organizations.id)),
      )
      .where(
        and(
          eq(sessions.tokenHash, hashToken(token)),
          isNull(sessions.revokedAt),
          sql`${sessions.expiresAt} > now()`,
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row || !row.isActive || row.deletedAt) return null;

    await this.db
      .update(sessions)
      .set({ lastUsedAt: new Date() })
      .where(eq(sessions.id, row.sessionId));

    return {
      sessionId: row.sessionId,
      userId: row.userId,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      email: row.email,
      name: row.name,
      role: row.role as Role,
      expiresAt: row.expiresAt,
    };
  }

  async revoke(token: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.tokenHash, hashToken(token)));
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }
}
