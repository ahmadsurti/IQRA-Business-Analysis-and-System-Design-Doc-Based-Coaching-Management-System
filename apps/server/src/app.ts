import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { buildApi } from './api';
import type { AppDeps, AppEnv } from './lib/context';
import { errorHandler } from './lib/errors';
import { createRateLimiter } from './lib/rate-limit';
import { noStore, originCheck, requestLogger, securityHeaders } from './middleware/security';
import { sessionMiddleware } from './middleware/session';
import { mountSystem } from './modules/system/routes';

export type { ApiType } from './api';

/** Builds the whole HTTP app from its dependencies. Tests call this with an in-memory database. */
export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const loginLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 40 });
  const now = deps.now ?? (() => new Date());

  app.use('*', requestId({ generator: () => crypto.randomUUID().slice(0, 8) }));
  app.use('*', async (c, next) => {
    c.set('db', deps.db);
    c.set('sqlite', deps.sqlite);
    c.set('config', deps.config);
    c.set('notifier', deps.notifier);
    c.set('now', now);
    c.set('loginLimiter', loginLimiter);
    await next();
  });
  app.use('*', requestLogger);
  app.use('*', securityHeaders(deps.config.NODE_ENV === 'production'));
  app.use('/api/*', noStore, originCheck, sessionMiddleware);

  app.route('/api', buildApi());

  app.get('/healthz', (c) => {
    deps.db.get(sql`SELECT 1`);
    return c.json({ ok: true });
  });

  mountSystem(app);

  app.notFound((c) =>
    c.req.path.startsWith('/api/')
      ? c.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
      : c.text('Not found', 404),
  );
  app.onError(errorHandler);
  return app;
}
