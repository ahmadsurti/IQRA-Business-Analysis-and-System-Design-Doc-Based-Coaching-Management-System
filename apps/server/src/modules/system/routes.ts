import type { Hono } from 'hono';
import type { AppEnv } from '../../lib/context';

/**
 * Mounted LAST by createApp. Owned by the "system" module: assetlinks.json, the built PWA's
 * static files and SPA fallback, downloads. Must not shadow /api/* or /healthz.
 */
export function mountSystem(_app: Hono<AppEnv>): void {}
