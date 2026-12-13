/** Fixed-window in-memory limiter. Fine for a single-process deployment. */
export function createRateLimiter(opts: { windowMs: number; max: number; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    /** Registers a hit; returns whether it is allowed and how long until the window resets. */
    hit(key: string): { allowed: boolean; retryAfterSec: number } {
      const t = now();
      if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= t) {
        entry = { count: 0, resetAt: t + opts.windowMs };
        hits.set(key, entry);
      }
      entry.count++;
      return {
        allowed: entry.count <= opts.max,
        retryAfterSec: Math.ceil((entry.resetAt - t) / 1000),
      };
    },
    reset(key: string) {
      hits.delete(key);
    },
  };
}
