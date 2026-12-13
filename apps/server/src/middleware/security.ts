import { createMiddleware } from 'hono/factory';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv } from '../lib/context';
import { forbidden } from '../lib/errors';

export const securityHeaders = (production: boolean) =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      manifestSrc: ["'self'"],
      workerSrc: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
    strictTransportSecurity: production ? 'max-age=31536000; includeSubDomains' : false,
    referrerPolicy: 'strict-origin-when-cross-origin',
    xFrameOptions: 'DENY',
  });

/**
 * CSRF defence in depth (cookies are SameSite=Lax and there is no CORS): for unsafe methods,
 * a browser-supplied Origin must match the host being served.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const origin = c.req.header('origin');
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        throw forbidden('Bad origin', 'BAD_ORIGIN');
      }
      const allowed = new Set<string>();
      const host = c.req.header('x-forwarded-host') ?? c.req.header('host');
      if (host) allowed.add(host);
      const publicUrl = c.get('config').PUBLIC_URL;
      if (publicUrl) allowed.add(new URL(publicUrl).host);
      if (!allowed.has(originHost)) throw forbidden('Bad origin', 'BAD_ORIGIN');
    }
  }
  await next();
});

export const noStore = createMiddleware<AppEnv>(async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

export const requestLogger = createMiddleware<AppEnv>(async (c, next) => {
  const started = performance.now();
  await next();
  const cfg = c.get('config');
  if (cfg.LOG_REQUESTS ?? cfg.NODE_ENV !== 'test') {
    console.log(
      JSON.stringify({
        level: 'info',
        rid: c.get('requestId'),
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        ms: Math.round(performance.now() - started),
        user: c.get('user')?.id ?? null,
      }),
    );
  }
});
