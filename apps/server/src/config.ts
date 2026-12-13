import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  DATABASE_PATH: z.string().default('./data/iqra.db'),
  /** Defaults to <dir of DATABASE_PATH>/backups. */
  BACKUP_DIR: z.string().optional(),
  /** Built web app (apps/web/dist). Served by the API process in production. */
  WEB_DIST: z.string().optional(),
  /** Public https origin, e.g. https://iqra.example.com. Used for links and CSRF origin checks. */
  PUBLIC_URL: z.string().url().optional(),
  /** Set true behind a single reverse proxy (Railway, Render, Caddy) so the client IP comes from X-Forwarded-For. */
  TRUST_PROXY: bool.default(false),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
  /** Android Trusted Web Activity: package name and signing-cert SHA-256 for assetlinks.json. */
  ANDROID_PACKAGE: z.string().optional(),
  ANDROID_SHA256: z.string().optional(),
  INITIAL_OWNER_NAME: z.string().optional(),
  INITIAL_OWNER_PHONE: z.string().optional(),
  LOG_REQUESTS: bool.optional(),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('\n  ');
    throw new Error(`Invalid environment configuration:\n  ${problems}`);
  }
  return parsed.data;
}
