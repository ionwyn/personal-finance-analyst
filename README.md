# Personal Finance Analysis

[![License: Proprietary](https://img.shields.io/badge/license-Proprietary-red.svg)](LICENSE)

Local-first personal finance dashboard for banking, spending, pay-cycle planning, and investment tracking.

The app syncs read-only banking data through Plaid and brokerage data through SnapTrade, stores it in your own PostgreSQL database, and renders a private Next.js dashboard.

![The dashboard, shown with demo data](public/docs/dashboard.jpg)

![The planning page, shown with demo data](public/docs/planning.jpg)

## Documentation

What each feature does, how its figures are worked out and where the data comes from is at
**`/docs`** in the running app (also under **Other → Docs** in the menu). The pages are written in
[`docs/guide`](docs/guide).

In short: banking through Plaid, investments through SnapTrade, spending analysis, pay cycles,
budgets, forecasts, a calendar, market research and an assistant, with a public demo on made-up data.

## Tech Stack

- Next.js 16 App Router
- React 19
- TypeScript 6
- PostgreSQL 16
- Prisma 7 with `@prisma/adapter-pg`
- Better Auth 1.7, with passkeys as the only way to sign in
- Plaid Transactions
- SnapTrade
- Recharts
- Vitest
- Docker Compose for local Postgres

## Getting Started

Pre-requisite:
For Compliance, Safety, and Security Reasons, this app is currently usable under local circumstances only. You must obtain and generate your own secrets through affiliated third party integrators: Plaid, SnapTrade, and TwelveData.

Install dependencies:

```bash
npm install
```

Create local environment config:

```bash
cp .env.example .env
npm run secrets
```

Use separate generated values for `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, and optionally `METRICS_TOKEN`.

Start Postgres and apply migrations:

```bash
npm run dev:db
npm run db:deploy
npm run db:generate
```

Seed the public demo tenant:

```bash
npm run db:seed
```

Start the app:

```bash
npm run dev
```

Make yourself a passkey. This prints a link that works once, within 15 minutes:

```bash
npm run auth:setup-link
```

Everyone else gets their link from **Admin → Team**. If someone has lost both their passkeys and their
recovery code, `npm run auth:setup-link -- --email someone@example.com` makes them a new one. Both need `APP_URL`, `AUTH_SECRET` and `DATABASE_URL` for the app the link is for. Whoever can
run this can sign in as anyone, so guard the database address like a password.

## Environment Variables

The assistant prompt configuration is gitignored. For Vercel deployments, add an
`ASSISTANT_CONFIG_JSON` environment variable containing the complete JSON object from
`assistant-config.json` (in **Project Settings → Environment Variables**), then redeploy. The build
creates the ignored file before Next.js compiles it. If the variable is unset, builds use the
tracked `assistant-config.example.json`; local builds keep an existing `assistant-config.json`.

Required for local app/database startup:

```env
DATABASE_URL="postgresql://finance:finance@localhost:5432/finance?schema=public"
APP_URL="http://localhost:3000"
TOKEN_ENCRYPTION_KEY=""
CRON_SECRET=""
```

`TOKEN_ENCRYPTION_KEY` is the legacy single-key format. New installs and key rotations can use
keyed encryption instead:

```env
TOKEN_ENCRYPTION_KEYS='{"2026-06":""}'
TOKEN_ENCRYPTION_ACTIVE_KID="2026-06"
```

During a rotation from the legacy key, keep the old key available until rotation and verification
finish:

```env
TOKEN_ENCRYPTION_KEY="old-key-for-current-v1-payloads"
TOKEN_ENCRYPTION_KEYS='{"2026-06":"new-key"}'
TOKEN_ENCRYPTION_ACTIVE_KID="2026-06"
```

Auth:

```env
AUTH_SECRET=""                   # At least 32 characters; signs the session cookies
PASSKEY_DOMAIN="localhost"       # The host in APP_URL. Changing it later voids every passkey
ADMIN_EMAILS="you@example.com"   # You, and anyone who shares your workspace
OWNER_EMAIL=""                   # Only needed when ADMIN_EMAILS lists several people
```

Notifications (optional):

```env
PUSH_PRIVATE_KEY=""              # From `npm run secrets`. Without it, nobody can turn them on
```

Keep this key the same. With a new one, everyone has to turn notifications on again. Browsers only
allow notifications over https, or on localhost.

Plaid:

```env
PLAID_ENV="sandbox"
PLAID_CLIENT_ID=""
PLAID_SECRET=""
PLAID_WEBHOOK_URL="http://localhost:3000/api/webhooks/plaid"
PLAID_VERIFY_WEBHOOKS="false"
```

SnapTrade:

```env
SNAPTRADE_CLIENT_ID=""
SNAPTRADE_CONSUMER_KEY=""
SNAPTRADE_USER_ID=""
SNAPTRADE_USER_SECRET_ENCRYPTED=""
```

Generate the encrypted SnapTrade user secret after token encryption env vars are set in `.env`:

```bash
npm run snaptrade:encrypt-secret
```

Paste the printed `SNAPTRADE_USER_SECRET_ENCRYPTED="..."` value into `.env`.

Rotate provider-token encryption only while the app and cron jobs are stopped, and after backing up
Postgres and `.env`:

```bash
npm run token-key:rotate -- --dry-run
npm run token-key:rotate -- --execute
```

The rotation script re-encrypts `PlaidItem.accessTokenEncrypted` rows in Postgres and prints a new
`SNAPTRADE_USER_SECRET_ENCRYPTED="..."` value to paste into `.env`. It never prints plaintext tokens.

`ADMIN_EMAILS` is required: with an empty list, nobody can sign in. **Everyone on it sees your
finances.** To add a teammate or another user, use Admin → Team in the app instead: they get their own
empty workspace. Roles are defined in `src/lib/access/permissions.ts`.

Optional:

```env
APP_TIMEZONE="America/Vancouver" # For scheduled syncs only; pages use the visitor's timezone.
TWELVEDATA_API_KEY=""
METRICS_TOKEN=""
OLLAMA_NUM_CTX="8192"            # How much the local model reads at once
BACKUP_PASSPHRASE=""             # Needed for npm run db:backup
OTEL_EXPORTER_OTLP_ENDPOINT=""   # Turns on tracing
OTEL_TRACES_SAMPLER_ARG="1"
POSTHOG_KEY=""                   # Also send usage events to PostHog
TELEMETRY_GATEWAY_URL=""         # Also send usage events to services/telemetry
TELEMETRY_GATEWAY_KEY=""         # Made by npm run telemetry:up, or on its server
```

## Observability

Everything here is free and runs on your machine:

```bash
docker compose --profile observability up -d
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm run dev
```

Open `http://localhost:3001` and choose Explore → Tempo. Traces cover page loads, API routes,
database queries, syncs, and each step of an assistant answer. Amounts, merchants, search text and
tokens are removed before anything leaves the app. Log lines carry the matching `trace_id`.

Usage tracking (which pages and features get used, where people get stuck, and page speed) is **off until each person turns
it on**, in Settings → Data & Account or the one-time invitation. The same switch controls Vercel Analytics,
Speed Insights and PostHog. Events go to `UsageEvent` for 180 days under a random `actorId`; only
`TelemetryIdentity` links that to a person, and "Delete" replaces it. When you record something new, or
share it with someone new, raise `POLICY_VERSION` in `src/lib/telemetry/contract/events.ts`: everyone is then
asked again.

**The event platform** in `services/telemetry` is optional. It queues those events in Redpanda, which speaks Kafka's
protocol, and stores them in ClickHouse, so that questions about millions of them stay quick. It used about 350 MB of
memory with 350,000 events, and is limited to 3 GB. `npm run telemetry:up` starts it, and its
[README](services/telemetry/README.md) explains the rest. Without it, events simply stay in Postgres. It can also
[run on a server of its own](services/telemetry/server/README.md), such as Oracle's free one.

`npm run telemetry:up -- --live` adds Flink, which works on events while they arrive: it joins tabs into visits, notices
when a page suddenly gets worse, and keeps track of who is here now. It needs about 1.5 GB more, and is limited to 2.8 GB.

**Admin → Behaviour** shows what those events say: who comes back, which features get used, where people drop out of a
flow, which pages annoy them, and what is going on right now. It needs the event platform and a role that opens Admin.
Switch it to **Simulated** to look around with made-up people. **Experiments** there shows half the people with tracking
on a new version of something, and says whether it helped. `src/lib/telemetry/contract/experiments.ts` describes them.
**What to do next** turns the other pages into a list of things to fix, estimates how many people may stop coming, and
works out which part of the app to suggest to whom. Both models are tested on two weeks they haven't seen, next to a
simple guess, and tips only use one that does better.

**Habits** (`/app/habits`) is the opposite of all that: notes about how you invest that only you can see. They stay in
Postgres, and lint rules stop the usage code and the habits code from importing each other.

## Backups

```bash
npm run db:backup
npm run db:restore -- backups/<file> postgresql://user:pass@localhost:5432/new_empty_db
```

Backups are encrypted with `BACKUP_PASSPHRASE` and test-opened before they count as done. Restoring
only works into an empty database, so it can't overwrite your data. Also keep a copy of `.env`:
linked bank tokens inside a backup need the same `TOKEN_ENCRYPTION_KEY`.

## Main Commands

```bash
npm run dev              # Start Next.js dev server
npm run build            # Production build
npm run start            # Start production server
npm run lint             # ESLint
npm run lint:fix         # ESLint autofix
npm run format           # Prettier write
npm run format:check     # Prettier check
npm run typecheck        # TypeScript check
npm run docs:check       # Were the guides updated with the code? (compares to origin/main)
npm test                 # Vitest test suite
npm run test:watch       # Vitest watch mode
npm run test:db          # Money totals against a real database (set TEST_DATABASE_URL)
```

Database:

```bash
npm run dev:db           # Start local Postgres
npm run db:migrate       # Create/apply local Prisma migration
npm run db:deploy        # Apply existing migrations
npm run db:generate      # Generate Prisma client
npm run db:studio        # Open Prisma Studio
npm run db:seed          # Seed mock demo data
npm run db:backup        # Encrypted backup into ./backups
npm run db:restore       # Restore a backup into an empty database
```

Operational scripts:

```bash
npm run sync:plaid       # Sync all Plaid items
npm run backfill:cycles  # Generate cycles and classify historical transactions
npm run seed:demo        # Alias for mock demo seeding
npm run secrets          # Print local secret values
npm run auth:setup-link  # Print a one-time link for creating a passkey
npm run snaptrade:encrypt-secret # Encrypt the SnapTrade user secret for .env
npm run eval:assistant-live        # Live Ollama assistant evals against local DB
npm run eval:assistant-live:budget # Budget-only live assistant evals
```

Assistant live evals are opt-in because they require local Ollama, a reachable
database, and a `personal` tenant with data. They are not part of `npm test`.

Legal pages are available at `/privacy`, `/terms`, `/security`, and `/contact`.

## Sync Jobs and APIs

Manual provider actions are exposed through authenticated API routes under:

- `/api/plaid/*`
- `/api/snaptrade/*`
- `/api/settings/*`
- `/api/cycles/*`

Scheduled jobs:

- `/api/jobs/plaid-sync`
- `/api/jobs/snaptrade-sync`
- `/api/jobs/notifications`

The bank sync stops taking new banks after 200 seconds and calls itself at `APP_URL` to carry on, so `APP_URL` has to be reachable from the server.

All accept `GET` or `POST` and require either:

```http
Authorization: Bearer $CRON_SECRET
```

or:

```http
x-cron-secret: $CRON_SECRET
```

Vercel cron runs Plaid daily at 09:00 UTC and SnapTrade daily at 09:30 UTC. It looks for things to
notify people about at 16:00 and 00:00 UTC, and the Plaid job does so too. Together they give every
timezone a check in the daytime.

On the demo deployment those three do nothing, and `/api/jobs/demo-seed` (daily at 08:00 UTC) rebuilds
the sample data. It needs `DEPLOYMENT_MODE=demo` and `CRON_SECRET`, and does nothing elsewhere.

Health and metrics:

- `/api/health/live`
- `/api/health/ready`
- `/api/metrics`

`/api/metrics` is protected by `METRICS_TOKEN` when configured, and disabled in production if no token is set.

## Data Model

Core tenant-scoped tables include:

- `Tenant`, `User` for tenancy
- `Passkey`, `AuthSession`, `EnrollmentTicket`, `RecoveryCode`, `AuthEvent` for signing in, recovery and
  a 180-day record of both
- `AccessGrant`, `AccessAudit` for who may sign in, their role, and a record of changes
- `PlaidItem`, `PlaidAccount`, `PlaidTransaction`, `BalanceSnapshot`, `SyncRun`
- `SnapTradeConnection`, `SnapTradeAccount`, `SnapTradePosition`, `SnapTradeCashBalance`, `SnapTradeSyncRun`
- `Debt`, `FinancialPlan`, `InsightDismissal`
- `UsageEvent`, `TelemetryIdentity`, `TelemetryConsentLog` for usage tracking and who agreed to it
- `PushDevice`, `NotificationSettings`, `SentNotification` for notifications, per person
- `Experiment` for which experiments are running
- `TelemetryErasure` for deletions the event platform still has to carry out
- `PayCycle`, `RecurringExpense`, `SavingsDestination`, `SettlementPattern`, `UserSettings`

Plaid access tokens and optional SnapTrade user secrets are encrypted with AES-256-GCM.
Legacy payloads use `TOKEN_ENCRYPTION_KEY`; keyed payloads use `TOKEN_ENCRYPTION_KEYS` plus
`TOKEN_ENCRYPTION_ACTIVE_KID`.

## Development Notes

- The demo seed uses local mock data, not a live Plaid sandbox item.
- Plaid transaction amounts follow Plaid convention: positive values are outflows, negative values are inflows.
- People in `ADMIN_EMAILS` share the `personal` tenant. Everyone added in Admin → Team gets their own.
- Unauthenticated users resolve to the `demo` tenant when it exists.
- Pay-cycle classification runs during Plaid sync and can be backfilled with `npm run backfill:cycles`.
- Production must not run with `PLAID_VERIFY_WEBHOOKS=false`.

## License

Copyright © 2026 Ionwyn Sean. All rights reserved.

This is proprietary software — see [LICENSE](LICENSE). No permission is granted to use, copy, modify, or distribute it without prior written consent.
