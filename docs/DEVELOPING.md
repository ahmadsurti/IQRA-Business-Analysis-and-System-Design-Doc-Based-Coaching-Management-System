# Developing IQRA

## Setup

```powershell
pnpm install          # Node 22+, pnpm 11
pnpm dev              # API on :8787, web on :5173 (proxies /api)
pnpm test             # all packages
pnpm typecheck
pnpm lint             # Biome
```

The database is a single SQLite file (`apps/server/data/iqra.db`, git-ignored). Delete it to start over.
Create the first owner: `pnpm --filter @iqra/server cli create-owner --name "Your Name" --phone 9876543210`.
Load demo data: `pnpm seed:demo` (refuses `NODE_ENV=production` and any database that already has students or users; `pnpm seed:demo --force` deletes the local database file and reseeds, so stop the API first). The README lists the demo logins.

## Repository layout

```
packages/shared      zod schemas, permission matrix, money/date helpers, API DTO types (the contract)
apps/server/src
  app.ts api.ts      app factory / route composition (ApiType is what the web client imports)
  db/                schema.ts (Drizzle), migrations/*.sql, client.ts, migrate.ts
  lib/               ids, crypto, errors, validate (zv), audit, sequences, access, notifier, rate-limit
  middleware/        session, auth (requireAuth / requirePermission), security headers
  modules/<name>/    routes.ts (HTTP) + service.ts (logic, takes a db, returns DTOs) + helpers
apps/server/tests    helpers.ts (createTestContext), seed.ts, *.test.ts
apps/web/src         React PWA
```

## Server conventions (read before adding anything)

1. **Routes are thin, services hold the logic.** A route validates (`zv('json', schema)`), checks permission, calls a service, returns JSON. Services take `DbLike` and return the DTO types from `@iqra/shared`.
2. **Declare full paths in each module router** and chain handlers (`new Hono<AppEnv>().get(...).post(...)`) so the typed client can infer them. Routers are mounted at `/` in `api.ts`.
3. **Authorization on every route.** `requirePermission('x:y')` for staff-only endpoints; `requireAuth()` + `assertStudentAccess(db, user, studentId, permission)` for endpoints a family may read for their own child. Never trust the client for role or student id.
4. **Errors**: throw `badRequest/unauthorized/forbidden/notFound/conflict` from `lib/errors`. Responses are `{ error: { code, message, fields? } }`. Validation failures are 422 via `zv`.
5. **SQLite transactions are synchronous.** Use `db.transaction((tx) => { ... })` with a *synchronous* callback. **Never `await` inside it.** Do async work first (e.g. hash passwords with `prepareCredentials()`) and pass results in.
6. **Money** is integer paise everywhere; format only at the edge (`formatINR`). **Dates** are `YYYY-MM-DD` IST strings; "today" is `todayIST(c.get('now')())`, never `new Date()` directly (tests control the clock).
7. **Audit** every sensitive mutation with `audit(tx, actor, {...})` inside the same transaction.
8. **Push** is fire-and-forget: `void c.get('notifier').toStudentFamilies(ids, msg)`. It never throws.
9. **Numbers** (admission, receipt) come only from `nextSequence()` inside the transaction that uses them.
10. **Migrations**: change `db/schema.ts`, run `pnpm db:generate`, commit the generated SQL. Never edit an applied migration. Triggers and seed rows live in hand-written migrations.
11. **Tests**: build a context with `createTestContext()`, seed with `tests/seed.ts`, call the API with `ctx.http(cookie)`. Test the happy path, validation, *and who must be refused*. No database mocks.

## Adding a module

Create `modules/<name>/{routes,service}.ts`, mount the router in `api.ts`, add tests in `tests/<name>.test.ts`, add the endpoint to `docs/API.md`.

## Releasing

See `docs/DEPLOY.md`.
