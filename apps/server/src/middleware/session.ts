import type { AuthUser } from '@iqra/shared';
import { and, eq } from 'drizzle-orm';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { sessions, users } from '../db/schema';
import type { AppEnv, Ctx } from '../lib/context';
import { sha256 } from '../lib/crypto';

export const SESSION_COOKIE = 'iqra_session';
export const SESSION_DAYS = 30;
const DAY_MS = 86_400_000;

export function setSessionCookie(c: Ctx, token: string, expires: Date): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: c.get('config').NODE_ENV === 'production',
    path: '/',
    expires,
  });
}

export function clearSessionCookie(c: Ctx): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

/** Resolves the cookie to a user (or null). Never rejects: auth is enforced by requireAuth. */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', null);
  c.set('sessionId', null);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const db = c.get('db');
    const now = c.get('now')();
    const id = sha256(token);
    const row = db
      .select({ s: sessions, u: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, id)))
      .get();
    if (row && row.s.expiresAt > now.toISOString() && row.u.active) {
      const user: AuthUser = {
        id: row.u.id,
        role: row.u.role,
        name: row.u.name,
        loginId: row.u.loginId,
        mustChangePassword: row.u.mustChangePassword,
      };
      c.set('user', user);
      c.set('sessionId', id);
      // Sliding expiry, written at most hourly.
      if (now.getTime() - new Date(row.s.lastSeenAt).getTime() > 3_600_000) {
        const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
        db.update(sessions)
          .set({ lastSeenAt: now.toISOString(), expiresAt: expiresAt.toISOString() })
          .where(eq(sessions.id, id))
          .run();
        setSessionCookie(c, token, expiresAt);
      }
    } else {
      clearSessionCookie(c);
    }
  }
  await next();
});
