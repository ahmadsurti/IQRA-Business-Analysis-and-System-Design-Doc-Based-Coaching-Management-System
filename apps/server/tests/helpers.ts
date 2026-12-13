import { createApp } from '../src/app';
import { type Config, loadConfig } from '../src/config';
import { type Db, openDatabase, type Sqlite } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { useFastPasswordHashingForTests } from '../src/lib/crypto';
import type { Notifier, PushMessage } from '../src/lib/notifier';
import { ensureCurrentAcademicYear } from '../src/modules/academics/current-year';

export interface SentPush {
  kind: 'users' | 'studentFamilies' | 'roles';
  targets: string[];
  message: PushMessage;
}

export interface HttpResult<T = any> {
  status: number;
  json: T;
  headers: Headers;
}

export interface TestContext {
  app: ReturnType<typeof createApp>;
  db: Db;
  sqlite: Sqlite;
  config: Config;
  /** Every push the app tried to send. */
  pushes: SentPush[];
  /** Move the app clock. Default: Monday 14 Dec 2026, 12:00 IST. */
  setNow(iso: string): void;
  now(): Date;
  /** HTTP client; pass a cookie to act as a signed-in user. */
  http(cookie?: string): {
    get(path: string): Promise<HttpResult>;
    post(path: string, body?: unknown): Promise<HttpResult>;
    put(path: string, body?: unknown): Promise<HttpResult>;
    patch(path: string, body?: unknown): Promise<HttpResult>;
    delete(path: string, body?: unknown): Promise<HttpResult>;
  };
}

/** A fresh app on a fresh in-memory SQLite with the REAL migrations. No mocks of the database. */
export function createTestContext(env: Record<string, string> = {}): TestContext {
  useFastPasswordHashingForTests();
  const { db, sqlite } = openDatabase(':memory:');
  runMigrations(db, sqlite);
  let clock = new Date('2026-12-14T06:30:00Z');
  ensureCurrentAcademicYear(db, '2026-12-14');
  const pushes: SentPush[] = [];
  const notifier: Notifier = {
    async toUsers(ids, message) {
      pushes.push({ kind: 'users', targets: ids, message });
    },
    async toStudentFamilies(ids, message) {
      pushes.push({ kind: 'studentFamilies', targets: ids, message });
    },
    async toRoles(roles, message) {
      pushes.push({ kind: 'roles', targets: roles, message });
    },
  };
  const config = loadConfig({ NODE_ENV: 'test', ...env });
  const app = createApp({ db, sqlite, config, notifier, now: () => clock });

  const send =
    (cookie?: string) =>
    async (method: string, path: string, body?: unknown): Promise<HttpResult> => {
      const headers: Record<string, string> = {};
      if (cookie) headers.cookie = cookie;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const res = await app.request(path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: res.status, json, headers: res.headers };
    };

  return {
    app,
    db,
    sqlite,
    config,
    pushes,
    setNow: (iso) => {
      clock = new Date(iso);
    },
    now: () => clock,
    http: (cookie) => {
      const s = send(cookie);
      return {
        get: (p) => s('GET', p),
        post: (p, b) => s('POST', p, b),
        put: (p, b) => s('PUT', p, b),
        patch: (p, b) => s('PATCH', p, b),
        delete: (p, b) => s('DELETE', p, b),
      };
    },
  };
}
