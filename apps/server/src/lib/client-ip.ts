import { getConnInfo } from '@hono/node-server/conninfo';
import type { Ctx } from './context';

export function clientIp(c: Ctx): string {
  if (c.get('config').TRUST_PROXY) {
    // The proxy appends the peer it saw, so the LAST entry is the one a client cannot forge
    // (a client can put anything at the front). Assumes exactly one trusted proxy hop.
    const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown'; // app.request() in tests has no socket
  }
}
