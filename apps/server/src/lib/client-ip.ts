import { getConnInfo } from '@hono/node-server/conninfo';
import type { Ctx } from './context';

export function clientIp(c: Ctx): string {
  if (c.get('config').TRUST_PROXY) {
    const forwarded =
      c.req.header('fly-client-ip') ??
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown'; // app.request() in tests has no socket
  }
}
