import { describe, expect, it } from 'vitest';
import { clientIp } from '../src/lib/client-ip';
import type { Ctx } from '../src/lib/context';

const ctx = (trustProxy: boolean, headers: Record<string, string>) =>
  ({
    get: () => ({ TRUST_PROXY: trustProxy }),
    req: { header: (name: string) => headers[name.toLowerCase()] },
  }) as unknown as Ctx;

describe('clientIp', () => {
  it('takes the entry the proxy appended, not the one a client can forge at the front', () => {
    expect(clientIp(ctx(true, { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }))).toBe('203.0.113.7');
  });
  it('ignores vendor headers a client could send itself', () => {
    expect(
      clientIp(
        ctx(true, {
          'fly-client-ip': '6.6.6.6',
          'cf-connecting-ip': '7.7.7.7',
          'x-forwarded-for': '203.0.113.7',
        }),
      ),
    ).toBe('203.0.113.7');
  });
  it('ignores forwarded headers entirely when no proxy is trusted', () => {
    expect(clientIp(ctx(false, { 'x-forwarded-for': '6.6.6.6' }))).toBe('unknown');
  });
});
