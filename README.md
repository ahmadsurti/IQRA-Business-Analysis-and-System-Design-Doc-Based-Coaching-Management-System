# IQRA

**Fees, attendance, results and notices for a tuition centre — in a phone-first app that installs from a link.**

IQRA replaces the notebook, the paper register and the WhatsApp forwards at a neighbourhood coaching centre (100–250 students). The owner sees who owes what in ten seconds and nudges them in one tap. Staff mark attendance in about thirty seconds. Parents and students open the app and see fees, attendance, marks and notices without phoning anyone.

It was designed from a hand-written business-analysis document for a real centre; the original documents are preserved at the git tag [`ba-docs-v1`](../../tree/ba-docs-v1).

## What V1 does

| For the owner | For staff | For students & parents |
|---|---|---|
| Add students one by one or **import a CSV**; batches and academic years | Mark attendance for a batch in one pass | One login per family (admission number + password) |
| **Fee ledger** per student: "Paid through Oct 2026", overdue months, advance | See the student list | Fees: what is paid, what is due, download receipts |
| Record a payment (cash / UPI / bank / cheque) → numbered **PDF receipt** | Create exams and enter marks | Attendance by month |
| **Dues dashboard** + one-tap WhatsApp reminders | Post notices | Exam results with percentage and rank |
| Void a mistaken payment with a reason (nothing is ever edited or deleted) | | Notices and push notifications |
| Staff logins, audit log, full data export | | Install on the home screen — no app store |

### How fees work

Fees are modelled like a bank statement, because that is how a local centre is actually paid. Each student has a monthly fee; IQRA raises one charge per month. Payments are just money received — they are **not** tied to a month by hand. IQRA settles payments against the oldest unpaid charge first and derives everything else. Paying monthly, paying 2–3 months together and paying the whole year at once are the same thing. Details: [docs/PRODUCT.md](docs/PRODUCT.md).

## Quick start

Requirements: Node 22+ and pnpm 11 (`corepack enable`). No database server, no Docker — data lives in one SQLite file.

```bash
pnpm install
pnpm seed:demo     # a demo institute with students, payments, attendance and exams (refuses to run in production)
pnpm dev           # API on :8787, web on :5173 (proxied)
```

Open http://localhost:5173 and sign in with a demo account (these exist only in demo data, never in production):

| Role | Login ID | Password |
|---|---|---|
| Owner | `9000000001` | `owner-demo-1` |
| Staff | `9000000002` | `staff-demo-1` |
| Student / parent | `IQ0001` … `IQ0005` | `family-demo-1` |

The seed refuses to run when the database already has data; `pnpm seed:demo --force` wipes the local database and reloads it (stop the API first).

| Command | What it does |
|---|---|
| `pnpm dev` | API + web with hot reload |
| `pnpm test` | All tests (server and web) |
| `pnpm typecheck` | TypeScript across the workspace |
| `pnpm lint` / `pnpm format` | Biome |
| `pnpm build` | Production build of the API and the PWA |
| `pnpm db:generate` | New SQL migration after editing `apps/server/src/db/schema.ts` |

## Stack

TypeScript end to end in a pnpm monorepo.

- **`packages/shared`** — validation schemas, money and date helpers, the permission matrix and API types, used by both sides.
- **`apps/server`** — [Hono](https://hono.dev) on Node, SQLite (WAL) through Drizzle, Zod, own session auth (scrypt, HttpOnly cookie), Web Push.
- **`apps/web`** — React 19, Vite, TanStack Query, Tailwind v4, an installable PWA with push notifications. The API client is typed from the server, so a changed endpoint fails the build instead of the user.

One Node process serves both the API and the built web app. It deploys straight from GitHub to a Vercel-style host (Railway recommended) with one small persistent volume for the database — no Docker. Hosting costs about US$5 a month; see [docs/DEPLOY.md](docs/DEPLOY.md).

## Documentation

| Doc | Read it for |
|---|---|
| [docs/PRODUCT.md](docs/PRODUCT.md) | The problem, personas, fee model, V1 scope, roadmap, rollout plan |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Decisions and the reasons for them, data model, security, operations |
| [docs/API.md](docs/API.md) | Every endpoint, who may call it, and its business rules |
| [docs/DEVELOPING.md](docs/DEVELOPING.md) | Local setup, repository layout, the conventions the code follows |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Deploying, backups and the restore drill, building the Android APK |

## Privacy

IQRA stores the names, phone numbers and attendance of minors. Access is enforced on the server for every request: a family can only ever see their own children, staff cannot see money, and every sensitive change is written to an append-only audit log. Passwords are hashed with scrypt; sessions are random tokens stored only as hashes. Keep your deployment private and your backups encrypted.

## License

Apache-2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
