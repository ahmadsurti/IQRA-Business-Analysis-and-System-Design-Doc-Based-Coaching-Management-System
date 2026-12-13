import type { AuthUser } from '@iqra/shared';
import type { Context } from 'hono';
import type { Config } from '../config';
import type { Db, Sqlite } from '../db/client';
import { unauthorized } from './errors';
import type { Notifier } from './notifier';
import type { createRateLimiter } from './rate-limit';

export type RateLimiter = ReturnType<typeof createRateLimiter>;

export interface AppDeps {
  db: Db;
  sqlite: Sqlite;
  config: Config;
  notifier: Notifier;
  /** Injectable clock so tests can control "today". */
  now?: () => Date;
}

export type AppEnv = {
  Variables: {
    db: Db;
    sqlite: Sqlite;
    config: Config;
    notifier: Notifier;
    now: () => Date;
    requestId: string;
    loginLimiter: RateLimiter;
    /** null when not signed in. */
    user: AuthUser | null;
    sessionId: string | null;
  };
};

// biome-ignore lint/suspicious/noExplicitAny: handlers have route-specific path/input generics
export type Ctx = Context<AppEnv, any, any>;

/** The signed-in user. Only call behind requireAuth / requirePermission. */
export function currentUser(c: Ctx): AuthUser {
  const user = c.get('user');
  if (!user) throw unauthorized();
  return user;
}
