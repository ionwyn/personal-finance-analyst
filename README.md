# Personal Finance Analysis

[![License: Proprietary](https://img.shields.io/badge/license-Proprietary-red.svg)](LICENSE)

Local-first personal finance dashboard for banking, spending, pay-cycle planning, and investment tracking.

The app syncs read-only banking data through Plaid and brokerage data through SnapTrade, stores it in your own PostgreSQL database, and renders a private Next.js dashboard.

<img width="2940" height="1678" alt="Screenshot 2026-05-19 at 10-17-13 WYN Financial Ltd  — Read-only finance terminal" src="https://github.com/user-attachments/assets/4a728ce2-ac0e-49a0-9a0f-8ad963777038" />

<img width="2940" height="1550" alt="Screenshot 2026-05-19 at 10-16-15 WYN Financial Ltd  — Read-only finance terminal" src="https://github.com/user-attachments/assets/b21c7cfb-6e12-41ad-8f9d-d6cc6589e9c7" />

## Features

- Plaid banking connection for Canadian transaction and balance data
- SnapTrade brokerage connection for investment accounts, holdings, cash balances, and CAD-equivalent portfolio value
- Dashboard with net worth, cashflow, recent transactions, category spend, and investment summary
- Transactions view with search, date/category/account filters, CSV export, and transfer/savings/settlement exclusions
- Spending Insight view for MTD/YTD category analysis
- Biweekly pay-cycle tracking with recurring expense accruals and safe-to-sweep suggestions
- Settings for paycheck anchors, employer patterns, recurring expenses, savings destinations, and settlement patterns
- Public demo tenant seeded from local mock data
- GitHub OAuth for private access, with optional email allowlist
- Prometheus-style metrics, health checks, and Vercel cron sync jobs

## Tech Stack

- Next.js 16 App Router
- React 19
- TypeScript 6
- PostgreSQL 16
- Prisma 7 with `@prisma/adapter-pg`
- NextAuth.js 4 with GitHub OAuth
- Plaid Transactions
- SnapTrade
- Recharts
- Vitest
- Docker Compose for local Postgres

## Getting Started

Pre-requisite:
For Compliance, Safety, and Security Reasons, this app is currently usable under local circumstances only. You must obtain and generate your own secrets through affiliated third party integrators: Plaid, SnapTrade, TwelveData, and GitHub.

Install dependencies:

```bash
npm install
```

Create local environment config:

```bash
cp .env.example .env
npm run secrets
```

Use separate generated values for `NEXTAUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, and optionally `METRICS_TOKEN`.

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

Open `http://localhost:3000`.

Unauthenticated users see the demo tenant at `/app`. Private settings and provider linking require GitHub OAuth.

## Environment Variables

The assistant prompt configuration is gitignored. For Vercel deployments, add an
`ASSISTANT_CONFIG_JSON` environment variable containing the complete JSON object from
`assistant-config.json` (in **Project Settings → Environment Variables**), then redeploy. The build
creates the ignored file before Next.js compiles it. If the variable is unset, builds use the
tracked `assistant-config.example.json`; local builds keep an existing `assistant-config.json`.

Required for local app/database startup:

```env
DATABASE_URL="postgresql://finance:finance@localhost:5432/finance?schema=public"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET=""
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
GITHUB_ID=""
GITHUB_SECRET=""
ADMIN_EMAILS="you@example.com"
```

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

`ADMIN_EMAILS` is required: with an empty list, nobody can sign in.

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
```

## Planning, Recap and "For you"

- **Planning** (`/app/plan`): a 30–90 day chequing forecast with a "can I afford it?" check, a debt
  payoff comparison, and a long-term projection. Everything is an estimate from your own data, and
  each page lists what it assumed.
- **Monthly Recap** (`/app/recap`): a spending calendar, no-spend days and streaks, and what changed.
- **For you** (dashboard): possible double charges, price increases, budgets running hot, a low
  balance ahead, failing connections, and good news. Hidden items stay hidden.

The forecast is only as good as its inputs: set your payday and confirm your regular bills first.

## Observability

Everything here is free and runs on your machine:

```bash
docker compose --profile observability up -d
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm run dev
```

Open `http://localhost:3001` and choose Explore → Tempo. Traces cover page loads, API routes,
database queries, syncs, and each step of an assistant answer. Amounts, merchants, search text and
tokens are removed before anything leaves the app. Log lines carry the matching `trace_id`.

Usage analytics (which pages and features get used, and page speed) go to your own `UsageEvent`
table for 180 days. View, clear or turn them off in Settings → Data.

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
npm run snaptrade:encrypt-secret # Encrypt the SnapTrade user secret for .env
npm run eval:assistant-live        # Live Ollama assistant evals against local DB
npm run eval:assistant-live:budget # Budget-only live assistant evals
```

Assistant live evals are opt-in because they require local Ollama, a reachable
database, and a `personal` tenant with data. They are not part of `npm test`.

## Application Routes

- `/` - marketing/sign-in landing page
- `/signin` - GitHub OAuth sign-in
- `/app` - main dashboard
- `/app/accounts` - Plaid and SnapTrade account status
- `/app/transactions` - searchable transaction table
- `/app/spending-insight` - MTD/YTD category spend analysis
- `/app/investments` - portfolio holdings and allocation
- `/app/cycles` - current pay cycle and safe-to-sweep view
- `/app/cycles/history` - historical pay cycles
- `/app/settings` - private configuration for cycle rules and patterns

Legal/static pages are available at `/privacy`, `/terms`, `/security`, and `/contact`.

## Sync Jobs and APIs

Manual provider actions are exposed through authenticated API routes under:

- `/api/plaid/*`
- `/api/snaptrade/*`
- `/api/settings/*`
- `/api/cycles/*`

Scheduled jobs:

- `/api/jobs/plaid-sync`
- `/api/jobs/snaptrade-sync`

Both accept `GET` or `POST` and require either:

```http
Authorization: Bearer $CRON_SECRET
```

or:

```http
x-cron-secret: $CRON_SECRET
```

Vercel cron runs Plaid every 6 hours on the hour and SnapTrade every 6 hours at minute 30.

Health and metrics:

- `/api/health/live`
- `/api/health/ready`
- `/api/metrics`

`/api/metrics` is protected by `METRICS_TOKEN` when configured, and disabled in production if no token is set.

## Data Model

Core tenant-scoped tables include:

- `Tenant`, `User`, `Account`, `Session` for tenancy and auth
- `PlaidItem`, `PlaidAccount`, `PlaidTransaction`, `BalanceSnapshot`, `SyncRun`
- `SnapTradeConnection`, `SnapTradeAccount`, `SnapTradePosition`, `SnapTradeCashBalance`, `SnapTradeSyncRun`
- `Debt`, `FinancialPlan`, `InsightDismissal`, `UsageEvent`
- `PayCycle`, `RecurringExpense`, `SavingsDestination`, `SettlementPattern`, `UserSettings`

Plaid access tokens and optional SnapTrade user secrets are encrypted with AES-256-GCM.
Legacy payloads use `TOKEN_ENCRYPTION_KEY`; keyed payloads use `TOKEN_ENCRYPTION_KEYS` plus
`TOKEN_ENCRYPTION_ACTIVE_KID`.

## Development Notes

- The demo seed uses local mock data, not a live Plaid sandbox item.
- Plaid transaction amounts follow Plaid convention: positive values are outflows, negative values are inflows.
- Private users are assigned to the shared `personal` tenant.
- Unauthenticated users resolve to the `demo` tenant when it exists.
- Pay-cycle classification runs during Plaid sync and can be backfilled with `npm run backfill:cycles`.
- Production must not run with `PLAID_VERIFY_WEBHOOKS=false`.

## License

Copyright © 2026 Ionwyn Sean. All rights reserved.

This is proprietary software — see [LICENSE](LICENSE). No permission is granted to use, copy, modify, or distribute it without prior written consent.
