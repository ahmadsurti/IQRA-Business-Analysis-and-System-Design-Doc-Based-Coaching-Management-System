# IQRA — Architecture

## 1. Constraints that drive every decision

| Constraint | Consequence |
|---|---|
| ~250 students, one institute, a few dozen daily users | Scale is a non-problem. **Correctness, simplicity and operability** are the problems. |
| Solo developer, V1 fast | One language, one repo, one deployable, one database. |
| Money and minors' data | Server-enforced authorization, immutable ledger, audit log, backups that have been *restored at least once*. |
| Users are on phones | Mobile-first PWA; installable; Android APK for people who prefer a file. |
| Dev machine has no Docker/Postgres | The database must run in-process locally with the same engine as production. |
| Future: other centres might want it | Single-tenant *per deployment* (one DB per institute), cleanly separable. No tenant-id plumbing now. |

## 2. Decisions (and what we rejected)

| Area | Choice | Why | Rejected |
|---|---|---|---|
| Language | **TypeScript everywhere** | One language, shared validation and types, easy to hand over. | Python + JS split |
| Backend | **Hono on Node** | Tiny, standards-based, typed RPC client, testable with `app.request()`. | Express (untyped), NestJS (ceremony), Supabase Edge Functions (cold starts, scattered logic) |
| Database | **SQLite** (WAL, `better-sqlite3`) | One file, real ACID transactions, same engine in dev/test/prod, millisecond queries at this size, trivial backup. Single writer *removes* the roll-number/receipt race conditions the old design needed locks for. | Supabase/Postgres (pausing free tier, no backups, RLS complexity, needs Docker locally), D1 (no interactive transactions, 10 ms CPU on free plan makes password hashing painful) |
| ORM / migrations | **Drizzle** + SQL migration files | Typed queries, readable SQL, migrations are plain committed `.sql`. | Prisma (heavy engine), raw SQL only (no types) |
| Validation | **Zod**, schemas shared by client and server | One source of truth for forms and API. | Hand-written checks |
| Auth | **Own, minimal**: scrypt password hashes, opaque session tokens (hashed in DB), HttpOnly cookie | No vendor, no SMS cost, full control of the "temporary password → forced change" flow. | Supabase Auth / Clerk (phone-OTP costs, UID-login workarounds), JWTs (cannot revoke) |
| Frontend | **React + Vite + TypeScript**, React Router, TanStack Query, Tailwind | Mature, maintainable by an intern, no SSR needed (authenticated app, no SEO). | Next.js static export (dynamic routes fight static export, service worker friction), Flutter/React Native (two stores to maintain) |
| PWA | `vite-plugin-pwa` (Workbox, custom service worker for push) | Installable, app-shell cache, update prompt. | Hand-rolled SW |
| Mobile | **PWA first**; APK via Trusted Web Activity from the same site | One codebase. APK is a thin wrapper, hosted on our own landing page. | Capacitor/native (only if we later need native-only APIs) |
| Notifications | **Web Push (VAPID)** via `web-push` | No vendor, no per-message cost. | FCM/OneSignal |
| WhatsApp | `wa.me` deep links with prepared text | Zero cost, no Meta approval. A human taps Send. | WhatsApp Business API |
| PDFs | Client-side (`pdf-lib`) | No server rendering, works offline once loaded, shareable via the Web Share API. | Headless-Chrome rendering |
| Hosting | **One Node process with one persistent volume**, deployed straight from GitHub on a Vercel-style platform (Railway recommended; Render or any small VPS also work). No Docker, no Kubernetes | ≈ US$5 / month. SQLite needs a persistent disk, so serverless (Vercel functions) is the wrong shape; the API and the web app are served from one origin so cookies and the PWA just work. | Vercel (no persistent disk), Fly.io/Docker (more moving parts than a 150-student centre needs), per-service SaaS stack |
| Backups | Nightly consistent snapshots on the volume (14 kept) + a one-click **Download full backup** for the owner to keep off-site | Fast rollback from the snapshots; the owner's monthly download covers losing the volume. | Litestream/object-storage replication (add later if the centre grows); "we'll remember to export" |
| Lint/format | **Biome** | One tool, zero config. | ESLint + Prettier stack |
| Tests | **Vitest**, in-memory SQLite, API tested through `app.request()` | Fast and real: the same migrations, no mocks of the database. | Mock-heavy unit tests |

## 3. System shape

```mermaid
flowchart LR
  subgraph Phone / Desktop
    PWA[React PWA<br/>service worker + push]
  end
  PWA -- "HTTPS, JSON, cookie session" --> API
  subgraph One Node process + volume
    API[Hono API + static PWA files]
    DB[(SQLite file<br/>WAL mode)]
    API --> DB
    JOB[Nightly snapshot job]
    JOB --> DB
  end
  DB -. "owner downloads a backup" .-> OWNER[Owner's own drive]
  API -- Web Push --> PUSH[Browser push service]
  PWA -. "wa.me link (human taps Send)" .-> WA[WhatsApp]
```

A modular monolith: one process serves the API and the built PWA from the same origin (no CORS, simple cookies).

```
apps/server/src
  app.ts            builds the Hono app (importable by tests and by the web client for types)
  config.ts         validated environment
  db/               schema.ts, client.ts, migrate.ts, migrations/*.sql
  lib/              crypto, time (IST), ids, errors, audit, rate-limit
  middleware/       session, permissions, security headers
  modules/          auth · users · institute · academics · students · fees · attendance · exams · notices · push · export
apps/web/src        routes (pages), components, lib (api client, auth, pdf, whatsapp)
packages/shared     zod schemas, permission matrix, money/date helpers
```

Each module owns its routes + service functions. Services take a `db` and return plain data, so they are unit-testable without HTTP.

## 4. Data model (core)

```mermaid
erDiagram
  institute ||--o{ academic_years : has
  academic_years ||--o{ batches : has
  users ||--o{ student_access : "family login → child"
  students ||--o{ student_access : ""
  students ||--o{ enrollments : ""
  batches ||--o{ enrollments : ""
  students ||--o{ fee_plans : "per academic year"
  students ||--o{ fee_charges : "one per month"
  students ||--o{ payments : "append-only"
  batches ||--o{ attendance_sessions : ""
  attendance_sessions ||--o{ attendance_marks : ""
  batches ||--o{ exams : ""
  exams ||--o{ exam_subjects : ""
  exam_subjects ||--o{ exam_marks : ""
  users ||--o{ sessions : ""
  users ||--o{ push_subscriptions : ""
```

Also: `notices`, `audit_log`, `counters` (admission and receipt sequences), `institute` (one row).

Design notes:

- **Student ID** (`IQ0001`) is a plain sequence. It is also the family's login. It never encodes class or year, because those change on promotion. The old design's `class+year+roll` UID breaks the moment a student is promoted.
- **Enrollment** = student ↔ batch (a batch belongs to an academic year). A student may sit in several batches. Promotion (V1.1) closes enrollments and opens new ones; history is untouched.
- **`student_access`** links a *login* to *students*. V1 creates one login per student, but siblings under one parent login is a data change, not a migration.
- **Dates**: business dates are `YYYY-MM-DD` strings in Asia/Kolkata (India has no DST). Instants are ISO-8601 UTC.

## 5. Invariants enforced in the database

| Invariant | Mechanism |
|---|---|
| Admission numbers and receipt numbers are unique and gap-free | Sequence row updated inside the same transaction; `UNIQUE` as the final guard. Single-writer SQLite makes this race-free. |
| Payments and charges are never edited or deleted | `BEFORE UPDATE/DELETE` triggers allow only the one-way "void" fields to be set. Corrections = void + re-enter. |
| Audit log is append-only | Same trigger technique. |
| One status per student per attendance session; one mark per student per exam subject | Composite primary keys. |
| Money is a positive integer in paise | `CHECK (amount > 0)`; no floats anywhere near money. |
| At least one active owner always exists | Checked in the transaction that demotes/deactivates a user. |

## 6. Fees engine (pure, heavily tested)

`settle(charges, totalPaid)` walks charges by due date and allocates money oldest-first, returning per-charge `paid / remaining / status` plus `outstanding`, `advance`, `paidThrough`, `overdueMonths`. It is a pure function in `apps/server/src/modules/fees/ledger.ts` with table-driven tests for: monthly payers, multi-month lumps, full-year prepay, partial payments, voided payments, mid-year fee changes, and over-payment.

Receipts store an allocation snapshot (`settle` before vs after the payment), so PDFs never drift.

## 7. Authorization

Roles: `owner`, `staff`, `family`.

| Capability | owner | staff | family |
|---|:-:|:-:|:-:|
| Fees, payments, fee plans | ✔ | ✘ | own child, read-only |
| Students: create / edit / import | ✔ | ✘ | ✘ |
| Students: view (incl. guardian phones) | ✔ | ✔ | own child |
| Attendance: mark | ✔ (any date, audited) | ✔ (today only) | ✘ |
| Attendance: view | ✔ | ✔ | own child |
| Exams: create / enter marks / publish | ✔ | ✔ | ✘ |
| Results: view | ✔ | ✔ | own child, published only |
| Notices: post | ✔ | ✔ | read (scoped to their batches) |
| Users, settings, audit, export | ✔ | ✘ | ✘ |

Enforcement is layered: **(1)** a `requirePermission()` middleware per route, **(2)** data scoping for family users (`student_access`) inside every service that returns student data, **(3)** database invariants for money. A table-driven test calls every endpoint as every role and asserts the expected status, so the matrix above is executable.

## 8. Security

- Passwords: scrypt (N=2¹⁵), per-user salt, constant-time compare. Temporary passwords are random, shown once, and force a change on first login. Changing a password revokes all other sessions.
- Sessions: 32-byte random token; only its SHA-256 is stored. Cookie is `HttpOnly; SameSite=Lax; Secure` in production, 30-day sliding expiry.
- Brute force: per-IP rate limit plus per-account lockout (5 failures → 15 minutes). Login errors are generic.
- CSRF: same-origin API, no CORS, `SameSite=Lax`, plus an `Origin` check on every unsafe method.
- Headers: strict CSP, `X-Content-Type-Options`, `Referrer-Policy`, HSTS in production.
- Input: every body/query validated with Zod; SQL only through parameterised Drizzle queries.
- Secrets live in environment variables / platform secret store, never in the repo.
- Family API responses are projected to safe fields (no phone numbers of other people, no other students).
- Privacy: no student directory for families; data export and deletion available to the owner.

## 9. Operations

| Topic | Approach |
|---|---|
| Deploy | Build from the repo (`pnpm install --frozen-lockfile && pnpm build`), run `pnpm start`; `railway.json` records the commands. Migrations run automatically at boot after a pre-migration snapshot. |
| Config | `DATABASE_PATH`, `BACKUP_DIR`, `PUBLIC_URL`, `TRUST_PROXY`, optional `VAPID_*` and `ANDROID_*`. There is no signing secret to leak: session tokens are random and only their hash is stored. |
| Backups | (a) nightly `VACUUM INTO` snapshot to `/data/backups`, 14 retained; (b) the owner downloads a full backup from Settings → Export at least monthly; (c) documented **restore drill** in `docs/DEPLOY.md`. Gap to know about: a lost volume can lose up to the time since the owner's last download. |
| Monitoring | `/healthz` (checks the DB) + free uptime monitor; structured JSON logs with request IDs. |
| Cost | ≈ US$3–5/month hosting + a few cents of object storage. Domain optional. |
| Upgrades | Migrations are forward-only SQL files; every schema change ships with a test that migrates from the previous version. |

## 10. Testing strategy

1. **Pure logic** (ledger, ranking, ID/receipt formatting, IST date handling): table-driven unit tests.
2. **API integration**: every route through `app.request()` against a fresh in-memory SQLite with the real migrations.
3. **Authorization matrix**: all endpoints × all roles.
4. **Concurrency**: parallel admissions/receipts produce unique, gap-free numbers.
5. **Manual UI pass** on a phone-sized viewport before each release; checklist in `docs/DEPLOY.md`.

## 11. Android and iPhone

- **Android, preferred path**: open the site in Chrome → *Install app*. Chrome creates a WebAPK: it behaves like a native app and needs no "unknown sources" permission.
- **Android, APK file**: for people who want something they can forward on WhatsApp. Built as a Trusted Web Activity from the live site (PWABuilder or Bubblewrap), signed once, hosted at `/downloads/`. The server publishes `/.well-known/assetlinks.json` from environment variables so the app opens full-screen without a browser bar. Steps in `docs/DEPLOY.md`.
- **iPhone**: no APK exists; Safari → Share → *Add to Home Screen*. Web Push works once installed (iOS 16.4+).

## 12. Upgrade paths we kept open

- **Postgres**: all queries go through Drizzle; the dialect can be swapped if write load or multi-region ever demands it.
- **Multi-institute SaaS**: one service + volume per institute (isolated data, simple pricing) before any shared-database multi-tenancy.
- **Realtime / offline**: add only when a real user problem demands it.
