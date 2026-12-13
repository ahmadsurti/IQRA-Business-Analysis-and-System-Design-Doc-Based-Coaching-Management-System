import { can, type Permission } from '@iqra/shared';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../lib/context';
import { forbidden, unauthorized } from '../lib/errors';

/**
 * Requires a signed-in user. Users holding a temporary password are blocked from everything
 * except the endpoints that pass `allowPasswordChange` (me, logout, change-password).
 */
export const requireAuth = (opts: { allowPasswordChange?: boolean } = {}) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) throw unauthorized();
    if (user.mustChangePassword && !opts.allowPasswordChange) {
      throw forbidden('Please set a new password first', 'PASSWORD_CHANGE_REQUIRED');
    }
    await next();
  });

/** Signed in AND holding the capability. Family users never hold global capabilities. */
export const requirePermission = (permission: Permission) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) throw unauthorized();
    if (user.mustChangePassword)
      throw forbidden('Please set a new password first', 'PASSWORD_CHANGE_REQUIRED');
    if (!can(user.role, permission)) throw forbidden();
    await next();
  });
