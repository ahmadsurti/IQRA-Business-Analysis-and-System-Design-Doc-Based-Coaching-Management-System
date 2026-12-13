import type { MeResponse } from '@iqra/shared';
import { changePasswordSchema, loginSchema } from '@iqra/shared';
import { and, eq, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { sessions, users } from '../../db/schema';
import { accessibleStudentIds } from '../../lib/access';
import { audit } from '../../lib/audit';
import { clientIp } from '../../lib/client-ip';
import { type AppEnv, currentUser } from '../../lib/context';
import {
  DUMMY_HASH,
  hashPassword,
  newSessionToken,
  sha256,
  verifyPassword,
} from '../../lib/crypto';
import { badRequest, tooMany, unauthorized } from '../../lib/errors';
import { zv } from '../../lib/validate';
import { requireAuth } from '../../middleware/auth';
import { clearSessionCookie, SESSION_DAYS, setSessionCookie } from '../../middleware/session';
import { getInstitute } from '../institute/service';
import { getStudentSummaries } from '../students/summary';
import { normalizeLoginId, toAuthUser } from '../users/service';

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export const authRoutes = new Hono<AppEnv>()
  .post('/auth/login', zv('json', loginSchema), async (c) => {
    const { loginId, password } = c.req.valid('json');
    const db = c.get('db');
    const now = c.get('now')();

    const limit = c.get('loginLimiter').hit(`ip:${clientIp(c)}`);
    if (!limit.allowed) {
      throw tooMany(
        `Too many attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`,
      );
    }

    const user = db
      .select()
      .from(users)
      .where(eq(users.loginId, normalizeLoginId(loginId)))
      .get();
    if (user?.lockedUntil && user.lockedUntil > now.toISOString()) {
      throw tooMany(
        'Too many wrong attempts. Please try again in a few minutes.',
        'ACCOUNT_LOCKED',
      );
    }

    // Always run a verification so response time does not reveal whether the ID exists.
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.active || !ok) {
      if (user) {
        const failed = user.failedLogins + 1;
        db.update(users)
          .set(
            failed >= MAX_FAILED
              ? {
                  failedLogins: 0,
                  lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString(),
                }
              : { failedLogins: failed },
          )
          .where(eq(users.id, user.id))
          .run();
      }
      throw unauthorized('Wrong ID or password', 'BAD_CREDENTIALS');
    }

    const token = newSessionToken();
    const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    db.transaction((tx) => {
      tx.update(users)
        .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: now.toISOString() })
        .where(eq(users.id, user.id))
        .run();
      tx.insert(sessions)
        .values({
          id: sha256(token),
          userId: user.id,
          lastSeenAt: now.toISOString(),
          expiresAt: expires.toISOString(),
          userAgent: c.req.header('user-agent')?.slice(0, 200) ?? null,
        })
        .run();
    });
    setSessionCookie(c, token, expires);
    return c.json({ user: toAuthUser(user) });
  })

  .post('/auth/logout', async (c) => {
    const sessionId = c.get('sessionId');
    if (sessionId) c.get('db').delete(sessions).where(eq(sessions.id, sessionId)).run();
    clearSessionCookie(c);
    return c.json({ ok: true });
  })

  .get('/auth/me', requireAuth({ allowPasswordChange: true }), (c) => {
    const db = c.get('db');
    const user = currentUser(c);
    const body: MeResponse = {
      user,
      institute: getInstitute(db),
      students:
        user.role === 'family' ? getStudentSummaries(db, accessibleStudentIds(db, user.id)) : [],
    };
    return c.json(body);
  })

  .post(
    '/auth/change-password',
    requireAuth({ allowPasswordChange: true }),
    zv('json', changePasswordSchema),
    async (c) => {
      const db = c.get('db');
      const user = currentUser(c);
      const { currentPassword, newPassword } = c.req.valid('json');
      const row = db.select().from(users).where(eq(users.id, user.id)).get();
      if (!row || !(await verifyPassword(currentPassword, row.passwordHash))) {
        throw badRequest('Your current password is wrong', 'BAD_CURRENT_PASSWORD', {
          currentPassword: 'Your current password is wrong',
        });
      }
      if (newPassword === currentPassword || normalizeLoginId(newPassword) === row.loginId) {
        throw badRequest('Choose a different password', 'WEAK_PASSWORD', {
          newPassword: 'Choose a different password',
        });
      }
      const passwordHash = await hashPassword(newPassword);
      const keep = c.get('sessionId');
      db.transaction((tx) => {
        tx.update(users)
          .set({ passwordHash, mustChangePassword: false, updatedAt: c.get('now')().toISOString() })
          .where(eq(users.id, user.id))
          .run();
        // Signing out other devices limits damage if the old password leaked.
        tx.delete(sessions)
          .where(
            keep
              ? and(eq(sessions.userId, user.id), ne(sessions.id, keep))
              : eq(sessions.userId, user.id),
          )
          .run();
        audit(
          tx,
          { id: user.id, name: user.name },
          {
            action: 'auth.password_changed',
            entity: 'user',
            entityId: user.id,
            summary: `${user.name} changed their password`,
          },
        );
      });
      return c.json({ ok: true });
    },
  );
