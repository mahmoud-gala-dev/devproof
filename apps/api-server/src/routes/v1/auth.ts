import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { changePasswordSchema, loginSchema } from '@devproof/shared-validation';
import { badRequest, unauthenticated } from '../../errors.js';
import { requireAuth } from '../../plugins/auth.js';

export async function authRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: app.env.LOGIN_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
      schema: { tags: ['auth'], summary: 'Sign in with email and password', body: loginSchema },
    },
    async (request, reply) => {
      const { email, password } = request.body as z.infer<typeof loginSchema>;
      const user = await app.services.users.authenticate(email, password);
      const session = await app.services.sessions.create({
        userId: user.userId,
        organizationId: user.organizationId,
        userAgent: request.headers['user-agent'] ?? null,
      });
      reply.setCookie(app.env.SESSION_COOKIE_NAME, session.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: app.env.COOKIE_SECURE,
        path: '/',
        maxAge: app.env.SESSION_TTL_HOURS * 3600,
      });
      await app.services.activity.record({
        organizationId: user.organizationId,
        actorUserId: user.userId,
        action: 'AUTH_LOGIN',
        entityType: 'user',
        entityId: user.userId,
        summary: `${user.name} signed in`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return {
        user: {
          id: user.userId,
          email: user.email,
          name: user.name,
          role: user.role,
          organizationId: user.organizationId,
          organizationName: user.organizationName,
        },
        expiresAt: session.expiresAt.toISOString(),
      };
    },
  );

  app.post('/auth/logout', { schema: { tags: ['auth'], summary: 'End the current session' } }, async (request, reply) => {
    if (request.sessionToken) await app.services.sessions.revoke(request.sessionToken);
    reply.clearCookie(app.env.SESSION_COOKIE_NAME, { path: '/' });
    return reply.status(204).send();
  });

  app.get('/auth/me', { preHandler: requireAuth(), schema: { tags: ['auth'], summary: 'Current session' } }, async (request) => {
    const auth = request.auth;
    if (!auth) throw unauthenticated();
    return {
      user: {
        id: auth.userId,
        email: auth.email,
        name: auth.name,
        role: auth.role,
        organizationId: auth.organizationId,
        organizationName: auth.organizationName,
      },
      expiresAt: auth.expiresAt.toISOString(),
    };
  });

  app.post(
    '/auth/change-password',
    { preHandler: requireAuth(), schema: { tags: ['auth'], summary: 'Change your own password', body: changePasswordSchema } },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof changePasswordSchema>;
      if (body.currentPassword === body.newPassword) {
        throw badRequest('The new password must be different from the current one');
      }
      await app.services.users.changePassword(auth.userId, body.currentPassword, body.newPassword);
      await app.services.sessions.revokeAllForUser(auth.userId);
      reply.clearCookie(app.env.SESSION_COOKIE_NAME, { path: '/' });
      return reply.status(204).send();
    },
  );
}
