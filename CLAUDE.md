# Personal Finance Analytics — CLAUDE.md

## What This Project Is

Local-first personal finance dashboard. Users link bank accounts via Plaid, which syncs transactions and balance snapshots into a local PostgreSQL database. A Next.js frontend renders interactive charts and transaction search. No financial data leaves your own database.

## Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript 6
- **Database**: PostgreSQL 16, Prisma 7 ORM, `@prisma/adapter-pg`
- **Auth**: Better Auth 1.7, passkeys only; `ADMIN_EMAILS` plus people added in Admin → Team
- **Banking**: Plaid (plaid-node 42), react-plaid-link 4
- **Charts**: Recharts 3
- **Security**: AES-256-GCM token encryption (Node.js crypto), JWT webhook verification (jose)
- **Testing**: Vitest 4
- **Infra**: Docker Compose (Postgres), Vercel (cron scheduling)

## Project Structure

```
src/
  app/
    api/
      auth/[...all]/        # Allow-list in front of the sign-in library
      auth/setup, recover, recovery-code, activity, passkeys, fresh/  # Our own sign-in routes
      plaid/
        link-token/         # POST: create Plaid Link token
        exchange-public-token/ # POST: exchange for access token
        items/[itemId]/
          sync/             # POST: manual transaction sync
          balance/          # POST: manual balance refresh
      jobs/plaid-sync/      # GET|POST: cron endpoint (daily via Vercel)
      jobs/notifications/   # GET|POST: tells people what's new, in the daytime (twice a day via Vercel)
      jobs/demo-seed/       # GET|POST: daily reseed of the demo workspace (demo deployment only)
      notifications/        # Turning them on in a browser, choices, sending a test
      webhooks/plaid/       # POST: Plaid webhook receiver
    app/                    # Protected pages (authenticated)
      page.tsx              # Dashboard
      accounts/page.tsx     # Linked accounts
      transactions/page.tsx # Search & filter
    demo/page.tsx           # Public sandbox demo (no login)
    admin/                  # Staff pages (role required): index, team/ and behaviour/
    signin/, setup/, recover/  # Signing in, creating a passkey, using a recovery code
  components/
    providers.tsx           # Client providers mounted from app/layout.tsx
    actions/                # Client-side action controls and menus; messages.tsx: dialogs and Undo
      account-row-menu.tsx
      item-actions.tsx
      plaid-link-button.tsx # Plaid Link provider/button
      snaptrade-actions.tsx
      sync-all-button.tsx
    layout/                 # App chrome shared by protected pages
      app-shell.tsx
      sidebar.tsx
      topbar.tsx
      mobile-nav.tsx        # Phones: the bar at the bottom and the menu behind "More" (nav-items.ts)
      theme-color.tsx       # A phone's own bars, in the colour of the theme
    shared/                 # Reusable visual primitives/helpers
      big-number.tsx
      charts.tsx            # Recharts: cashflow, balance line
      category-icon.tsx     # A category's picture on a tile of its colour
      logo.tsx              # The five bars
      sparkline.tsx
      sym-logo.tsx
      tint.ts               # A colour as a quiet tile with readable words on it
    features/               # Route/domain-specific component groups
      dashboard/
        dashboard-view.tsx
        chart-panels.tsx
        kpi-strip.tsx
        linked-items-panel.tsx
        recent-transactions-panel.tsx
        insights-panel.tsx
        category-spend-panel.tsx
        investments-card.tsx
        types.ts
      cycles/
        cycle-view.tsx
        category-bar.tsx
        discovery-panel.tsx
        sweep-prompt.tsx
      investments/
        investments-view.tsx
      behaviour/            # Dashboards about how the app is used (/admin/behaviour)
      habits/               # Private notes about how someone invests (/app/habits)
      settings/
        pay-cycle-section.tsx
        recurring-expenses-section.tsx
        savings-destinations-section.tsx
        settlement-patterns-section.tsx
        notifications-section.tsx
        settings-form.tsx
      spending-insight/
        spending-insight-view.tsx
      transactions/
        transactions-toolbar.tsx
    ui/                     # Generic UI controls exported via ui/index.ts
      button.tsx
      date-range-picker.tsx
      input.tsx
      menu.tsx
      page-header.tsx
      panel.tsx
      segmented-control.tsx
      select.tsx
      status-pill.tsx
      switch.tsx
  lib/
    analytics.ts            # getDashboardData(), getTransactionsForTenant()
    session.ts              # getSession(): the only way to ask who is signed in
    auth/                   # Library setup, settings, tickets, recovery codes, events, browser client
    tenant.ts               # Tenant lookup/creation
    http.ts                 # requireUserTenant(), requireOwnedPlaidItem()
    env.ts                  # Env var validation
    format.ts               # Currency/date utils
    prisma.ts               # Prisma singleton
    cron.ts                 # CRON bearer token verification
    notifications/          # Push messages: kinds, wording, what's due, who gets them
    plaid/
      client.ts             # Plaid API client
      sync.ts               # syncPlaidItem() — cursor-based pagination
      items.ts              # exchangeAndStorePlaidItem()
      accounts.ts           # refreshAccounts(), captureBalanceSnapshot()
      webhook.ts            # JWT signature verification
      errors.ts             # Plaid error normalisation
      normalize.ts          # Transaction/account data normalisation
    security/
      token-crypto.ts       # encryptToken() / decryptToken() — AES-256-GCM
prisma/
  schema.prisma             # Data model
  seed.ts                   # DB seed
  migrations/
scripts/
  sync-plaid.ts             # Manual sync trigger
  seed-demo.ts              # Plaid Sandbox demo data seeder
  print-secret.ts           # Secret key generator
  auth-setup-link.ts        # One-time link for creating a passkey
  make-icons.ts             # Draws every icon from the logo
```

## Database Models

| Model                 | Purpose                                                        |
| --------------------- | -------------------------------------------------------------- |
| `Tenant`              | PERSONAL or DEMO; all data is tenant-scoped                    |
| `User`                | A person; belongs to one Tenant                                |
| `Passkey`             | Public half of a passkey (Better Auth's table)                 |
| `AuthSession`         | Someone signed in, with `lastActiveAt` for the idle limit      |
| `EnrollmentTicket`    | Right to create one passkey: setup link or recovery. Hash only |
| `RecoveryCode`        | One per person, replaced after use. Hash only                  |
| `AuthEvent`           | Sign-ins, passkey changes, exports; cleared after 180 days     |
| `AccessGrant`         | Someone allowed to sign in, with a role (Admin → Team)         |
| `AccessAudit`         | Every change to who has access; only added to                  |
| `RateLimit`           | How often something was done lately, under a hashed key        |
| `PlaidRevocation`     | Bank tokens Plaid still has to end; retried by the daily job   |
| `PlaidItem`           | A linked bank connection (encrypted access token, sync cursor) |
| `PlaidAccount`        | An individual account under a PlaidItem                        |
| `PlaidTransaction`    | Transaction record; soft-deleted via `removed=true`            |
| `BalanceSnapshot`     | Point-in-time balance capture (immutable)                      |
| `SyncRun`             | Audit log: source, status, counts, errors                      |
| `UsageEvent`          | Usage records, under a random `actorId`                        |
| `TelemetryIdentity`   | Whether a person agreed to tracking, and their `actorId`       |
| `TelemetryConsentLog` | Every tracking decision; only added to                         |
| `TelemetryErasure`    | Old `actorId`s the event platform still has to delete          |
| `Experiment`          | Whether each experiment is off, running or on for everyone     |
| `CustomCategory`      | A category someone made; transactions hold its name            |
| `CategoryRule`        | "Everything from this merchant goes in that category"          |
| `PushDevice`          | Browser with notifications on; `NotificationSettings`: choices |
| `SentNotification`    | What a person was told, so they hear it once                   |
| `HabitTracking`       | Since when habits are on; `HabitPeriod` has earlier times      |
| `HabitEvent`          | One person's portfolio checks, reading, watchlist changes      |
| `DecisionNote`        | A decision someone wrote down, and how it turned out           |
| `ToolModel`           | What the platform learned about which tool to suggest to whom  |

## Key Behaviours

### Amount Sign Convention

Positive = expense/debit. Negative = income/credit deposit. This is the Plaid convention.

### Transaction Sync (syncPlaidItem)

1. Check 15-minute sync lock → skip if locked
2. Create `SyncRun` (RUNNING)
3. Decrypt access token
4. Call `/transactions/sync` with cursor pagination (500/page)
5. Upsert added/modified; mark removed → `removed=true`
6. Refresh account list
7. Capture balance snapshot (daily prod, every sync for sandbox/demo)
8. Update `SyncRun` (SUCCESS), update `PlaidItem` (cursor, lastSyncAt)

### Sync Triggers

- **Manual**: user clicks "Sync" on `/app/accounts`
- **Scheduled**: Vercel cron → `/api/jobs/plaid-sync` once a day (`vercel.json`). `lib/plaid/daily-sync.ts` takes banks longest
  ago first (`PlaidItem.scheduledSyncAt`), and `daily-job.ts` carries on in a new request before the host's time limit.
  Anything that has to happen daily goes in its `cleanUp()`, which only the last part runs
- **Webhook**: Plaid `SYNC_UPDATES_AVAILABLE` → `/api/webhooks/plaid`. What Plaid says about a bank itself (`ITEM` webhooks:
  about to disconnect, needs a new sign-in, new accounts) goes to `lib/plaid/item-events.ts`, which keeps it on `PlaidItem`

### Dashboard Analytics (getDashboardData)

- `getDashboardParts()` gives the page the same numbers in pieces, so each panel waits only for its own (`<When ready>` inside
  `<Suspense>`). `getDashboardData()` waits for all of them
- Changes are against the same days of last month (`samePartOfLastMonth()`), never the whole month
- 6-month transaction window
- Current balance = sum of `currentBalance` across all accounts
- Monthly income/spend from current calendar month
- Cashflow chart = per-month income vs spending for last 6 months
- Category & merchant spend = top 8 by amount in last 90 days (positive amounts only)
- Balance history = daily snapshots aggregated by day label

### Security

- Plaid access tokens: AES-256-GCM with random IV, stored as encrypted string
- Plaid webhooks: verified via ES256 JWT against Plaid's public keys
- Cron endpoint: `Authorization: Bearer $CRON_SECRET` or `x-cron-secret: $CRON_SECRET`
- Signing in: `getSession()` in `lib/session.ts` checks the 24-hour limit, the idle hour and the person's
  access on every request. Don't call the library elsewhere. A new library address stays unreachable until
  it's added to the allow-list in `api/auth/[...all]/route.ts`
- Sensitive actions need a passkey used in the last 5 minutes: `requireFreshPasskey()`, or `session.isFresh`
  with `passkeyRequired()`. In the browser, wrap the call in `useConfirmIdentity()`, or use `useDownload()`
- Offline copies are encrypted with a key that only the person's passkey opens (`lib/pwa/offline-lock.ts`).
  Raise `CACHE_NAME` in `public/sw.js` whenever what they store changes
- `PASSKEY_DOMAIN` must never change by accident: every passkey stops working. `APP_URL` may change
- Workspaces: `ADMIN_EMAILS` people share the `personal` tenant; people with an `AccessGrant` get their own.
  `getUserTenant()` works the tenant out from the email on every request, so don't write `User.tenantId` elsewhere
- Leaving: `lib/workspace/close.ts` closes a workspace. `lib/access/leaving.ts` deletes someone who shares the owner's, or whose
  access ended 30 days ago, and the workspace that's theirs alone, never the shared one. Anything new
  that is stored per person or tenant needs a cascade to `User` or `Tenant`, or a line there
- Roles: `lib/access/permissions.ts`. Every page under `/admin` calls `requirePagePermission()` and every
  route under `/api/admin` calls `requirePermission()`; the layout alone isn't enough
- Rate limits: `await rateLimitRequest()` counts in Postgres for every copy of the server together. Only `proxy.ts`
  counts in memory. Anything that costs money per use also gets a limit per person, like `lib/assistant/daily-limit.ts`
- `src/lib/isolation/` proves that nobody can reach someone else's data: it fills every table for one person, then calls
  every route and page as another. A new route or page fails there until it's listed. Run it with `npm run test:db`
- `vitest.setup.ts` hides the real settings from tests and blocks the internet, so a test brings its own of both
- SnapTrade has one app-wide login, the owner's. Check `ownsBrokerageLogin()` before using it
- A `DISABLED` brokerage is signed out. Reconnecting keeps its SnapTrade id, so history stays; linking it as new doesn't

## Commands

```bash
npm run dev          # Start Next.js dev server (localhost:3000)
npm run dev:db       # Start Docker PostgreSQL container
npm run db:deploy    # Run Prisma migrations
npm run db:seed      # Seed initial data
npm run seed:demo    # Seed Plaid Sandbox demo tenant
npm run sync:plaid   # Manual one-off Plaid sync
npm run secrets      # Generate AUTH_SECRET, TOKEN_ENCRYPTION_KEY, CRON_SECRET, PUSH_PRIVATE_KEY values
npm run auth:setup-link  # One-time link for creating a passkey; -- --email for someone else
npm run typecheck    # TypeScript type check
npm test             # Vitest unit tests
npm run lint         # ESLint
npm run build        # Production build (also applies migrations to DATABASE_URL)
npm run test:db      # Integration tests; needs TEST_DATABASE_URL
npm run db:backup    # Encrypted backup; needs BACKUP_PASSPHRASE
npm run telemetry:up        # Start the event platform (Docker); telemetry:down stops it. -- --live adds Flink
npm run telemetry:simulate  # Fill it with made-up people
npm run telemetry:drain     # Send it the events waiting in DATABASE_URL; -- --all sends every event again
```

## Environment Variables

```
DATABASE_URL=                  # PostgreSQL connection string
APP_URL=http://localhost:3000  # The app's exact address; passkeys are refused from any other
PASSKEY_DOMAIN=localhost       # The host passkeys belong to
AUTH_SECRET=                   # From `npm run secrets`; signs the session cookies
ADMIN_EMAILS=                  # Comma-separated; everyone here shares the owner's workspace
OWNER_EMAIL=                   # Only needed when ADMIN_EMAILS lists several people
PLAID_ENV=sandbox              # sandbox | development | production
PLAID_CLIENT_ID=
PLAID_SECRET=
TOKEN_ENCRYPTION_KEY=          # 32-byte key for AES-256-GCM
CRON_SECRET=                   # Bearer token for cron endpoint
PUSH_PRIVATE_KEY=              # Optional: turns on notifications; from `npm run secrets`
VALAFI_API_KEY=                # Vala-Fi supply-chain API (optional; free tier)
OLLAMA_BASE_URL=               # Local Ollama server (default http://localhost:11434)
OLLAMA_MODEL=                  # Assistant model (default qwen2.5:7b)
OLLAMA_NUM_CTX=                # Tokens the local model reads at once (default 8192)
APP_TIMEZONE=                  # Timezone for scheduled work; pages use the visitor's own
BACKUP_PASSPHRASE=             # Encrypts npm run db:backup
OTEL_EXPORTER_OTLP_ENDPOINT=   # Turns on tracing (docker compose --profile observability)
POSTHOG_KEY=                   # Optional: also send usage events to PostHog (only from people who agreed)
TELEMETRY_GATEWAY_URL=         # Optional: event platform (services/telemetry)
TELEMETRY_GATEWAY_KEY=         # Made by npm run telemetry:up
OPENAI_API_KEY=                # Optional OpenAI assistant backend
OPENAI_MODEL=                  # Optional OpenAI model (default gpt-5.4-nano)
OPENAI_REASONING_EFFORT=       # none|minimal|low|medium|high|xhigh (default low)
ASSISTANT_DAILY_LIMIT=         # Questions a person may have answered by OpenAI in a day (default 50)
```

## Supply Chain (Vala-Fi)

Bloomberg-SPLC-style supply-chain intelligence under **Investing → Supply Chain**
(`/app/supply-chain` hub with `/explorer` and `/path` sub-pages), plus a Supply
Chain tab on position detail pages and a risk teaser on the dashboard.

- **Provider**: Vala-Fi (`https://api.valafi.dev`, `X-API-Key`). SEC-filing
  derived → US-listed issuers only (`isLikelyUsListed` filters before spending).
- **Free tier is the hard constraint**: 50 requests/day, **10 unique tickers/day**,
  5 results/query, 2-hop max, strength hidden, evidence on first 2 results.
- **Governor** (`lib/valafi/governor.ts`) meters every live call. A ticker is
  "spent" only on the first live company lookup that day (`ValafiTickerDay`);
  cache hits are free. New companies auto-load, but spending past
  `TICKER_CONFIRM_THRESHOLD` (8/10) needs confirmation and hard-stops at the caps.
  The meter reconciles against `/dev/usage` once a day.
- **Cache** (`lib/valafi/cache.ts`, `ValafiCache`): long TTLs (profile 30d,
  relationships 7d) + negative caching (EMPTY 30d / ERROR 6h), mirroring the
  `MarketIntelFetch` pattern. Cache rows are global (the graph isn't tenant-scoped).
- **No automation** — every fetch is on-demand. Portfolio monitoring
  (`ValafiPortfolio`) is user-initiated; the enable route brackets registration
  with `/dev/usage` reads to report its real quota cost.
- All access goes through `lib/valafi/service.ts` → `/api/valafi/*`; the API key
  never reaches the client.

## AI Assistant (`/app/assistant`)

A chat assistant that answers questions about the user's own finances using a
local Ollama model by default, with an optional OpenAI backend. Local mode keeps
model calls on the machine. OpenAI mode sends redacted prompt/evidence to the
OpenAI API and can opt into hosted web search. The model never calculates and
never invents: the server is the source of truth.

- `lib/assistant/context.ts` — `buildFinancialContext()` builds a compact,
  server-computed _facts block_ (reuses `getDashboardData` + `getSpendingInsight`).
  All derived figures (YTD, annualised pace) are computed here in TypeScript.
- `lib/assistant/query.ts` — for row-level questions the model emits a constrained
  JSON plan (Zod-validated); the server runs `getTransactionsForTenant`, then
  **hard-caps to ≤50 projected rows** before they reach the model.
- `lib/assistant/prompt.ts` — plan prompt + narration prompt (anti-hallucination
  contract: cite only provided data; say "I don't have that" otherwise).
- `lib/assistant/ollama.ts` — thin Ollama client (`/api/chat`, streaming).
- `lib/assistant/openai.ts` — optional OpenAI Responses SDK client with prompt
  redaction, low-effort reasoning summaries, and opt-in web search.
- `lib/assistant/pipeline.ts` — shared 2-step flow (plan → optional evidence
  fetch → streamed narration), used by both the API route and live eval runner.
- `app/api/assistant/chat/route.ts` — authenticated streaming HTTP wrapper;
  returns 503 if Ollama is unreachable.
- `scripts/eval-assistant-live.ts` — opt-in live eval runner against local
  Ollama + DB (`npm run eval:assistant-live`, or budget-only via
  `npm run eval:assistant-live:budget`).

## Planning, Insights and Recap

- `lib/planning/` — pure maths used by both server and browser: `forecast.ts` (daily chequing
  balance), `pay-schedule.ts`, `debt.ts`, `longterm.ts` (seeded simulation, today's dollars),
  `health.ts`. `getPlanData.ts` loads the inputs. Card purchases count on the day they're made, and
  the current card balance as one payment.
- `lib/budgets/allocate.ts` — which savings goal a transfer counts for. Never add up transfers per goal anywhere else.
- `lib/investments/realized.ts` — gains on sold shares, from average cost per account. It answers null, never a guess, when
  the brokerage's history doesn't add up to what's held.
- `lib/insights/rules.ts` — the dashboard's "For you" rules, pure and tested. `key` must stay the
  same while the news is the same, or a dismissal won't stick.
- `lib/recap/recap.ts` — the monthly recap. Confirmed bills don't break a no-spend day.
- Assistant intents `cash_forecast`, `debt_payoff` and `money_checkup` reuse the same functions
  (`lib/assistant/planning.ts`). `lib/assistant/grounding.ts` checks every figure in an answer
  against the data the model was given; `stream-protocol.ts` defines the stream both sides read.

## The Look

- Everything comes from `src/styles/_tokens.scss`, and `src/styles/look.test.ts` stops anything else: no colours of your own
  in a style file or component, seven text sizes (12, 13, 14, 16, 26, 28, 40), corners of 8, 12 or full (4 for boxes
  under 24px), and one typeface, Figtree. Figures line up because of `tabular-nums`, so there's no second typeface for them
- Amber means today, the main button, or what's picked, and nothing else. A chart's line is
  neutral, and today is the amber bar at its end, like the last bar of the logo
- One figure per page may be 40px: the one the page is about. Other key figures are 26px
- Categories: `categoryColor()` (`lib/spending/color.ts`) and `<CategoryIcon>`. A new code of Plaid's needs a picture there
- The logo is `<Logo>` (`components/shared/logo.tsx`): five bars, the last one amber. After changing it, run
  `npx tsx scripts/make-icons.ts`, which draws every icon, and raise `CACHE_NAME` in `public/sw.js`
- The theme follows the device until someone picks one. `[data-theme]` works on any element, which is how Settings draws its
  previews. `styles/page-color.ts` holds the page's colour for what can't read the tokens, such as the phone's own bars

## Readable Text

- Text is at least 12px, and at least 4.5:1 against what's behind it in both themes. `src/styles/readable-text.test.ts`
  checks the sizes and colour tokens. Never fade text with `opacity`; use `--text-3`, the quietest that's still readable
- The amber accent as the colour of words is `--accent-text`; `--accent` is for lines, fills and dots. Category colours
  are for shapes. As a tile with words or a picture on it, use `tint()` (`components/shared/tint.ts`)
- Red (`--neg`) means something is wrong or got worse. Money spent is neutral: `--text` for amounts, `--spend` in charts.
  Money in is green
- Titles and labels are in sentence case. Capitals are only for small tags (`src/styles/sentence-case.test.ts`)

## Notifications

- Per person and off until turned on in a browser. `PUSH_PRIVATE_KEY` must not change: every browser would have to turn them on again
- `lib/notifications/check.ts` looks at the money now and tells people what's new. Nothing is queued: at night, in the person's
  own timezone, it does nothing and the next check looks again. Only `tellAboutSecurity()` sends at any hour
- An alert's `key` must stay the same while the news is the same, or people are told twice
- `plain` is what a locked screen shows by default: no names and no amounts. `alerts.test.ts` checks it
- `PUSH_SERVERS` in `push.ts` lists the only hosts it sends to, because the address comes from the browser
- A new kind needs an entry in `kinds.ts`, a column in `NotificationSettings`, a field in `choicesSchema` and a line in the guide

## Dates and Money Rules

- "Today" comes from `lib/app-day.ts`, never `new Date()`. Pages and routes load dated data inside
  `inVisitorZone()` (`lib/visitor-zone.ts`), which uses the browser's timezone from the `tz` cookie;
  scheduled work falls back to `APP_TIMEZONE`. Transaction dates are UTC midnights, so month and day
  maths use UTC. Weeks start on Sunday (`WEEKDAYS` in `lib/calendar/dates.ts`).
- When payday is, and which pay cycle a date falls in, comes from `lib/cycles/pay-rule.ts` only. `alignPayCycles()` redraws all
  cycles, deleting the old rows, when the paydays in Settings differ from `UserSettings.cyclesDrawnFor`. Don't keep a cycle's id
  around, and give anything new that hangs off a cycle a way to move by date in `lib/cycles/generate.ts`
- Whether a bill is paid, and which due date a payment was for, comes from `lib/cycles/paid-bills.ts` only. Payday, Planning, the
  calculator and what's left at the end of a cycle all ask there
- What counts as spending or income is decided in `lib/spending/classify.ts`, in both its
  in-memory and SQL forms. `finance-totals.integration.test.ts` keeps them equal.
- Bank amounts and balances are stored in Canadian dollars, converted by `lib/fx/cad.ts` when they're saved, so anything can add
  up `amount` and `currentBalance`. The bank's own figure is in `originalAmount`/`originalCurrent`; show it with `<OriginalAmount>`.
  Whatever saves an amount from a bank goes through `amountInCad()` or `balancesInCad()`
- `categoryPrimary` is the category in use: a code of Plaid's, or the name of someone's own (`CustomCategory`). Show it with
  `formatCategoryName()` and colour it with `categoryColor()`. What wins is decided in `lib/spending/choices.ts`: picked for the
  transaction, then for the merchant (`CategoryRule`), then the bank's. Only change it through `lib/spending/recategorize.ts`

## Telemetry

- Tracing: `src/instrumentation.ts` and `lib/telemetry/`. Use `withSpan()`; attributes hold kinds
  and counts only, never amounts, merchants or text.
- Usage tracking is off until a person agrees (`lib/telemetry/consent.ts`), per person and not per tenant.
  Only save events under an id from `getActorId()`. Anything that collects or sends usage, third-party
  scripts included, is mounted inside `TelemetryProvider`, never in the root layout
- Usage events must be declared in `lib/telemetry/contract/`, with the wording people see before agreeing;
  the server rejects anything else. Recording or sharing something new means raising `POLICY_VERSION`
- New buttons, panels and forms: add an id to `contract/registry.ts` and label the element with `data-track`,
  `data-widget` (or `<Panel widget>`) or `data-form`, plus `formSubmitted()` once saved. `registry.test.ts`
  fails if the two don't match. `data-silent` marks a button that works without changing the page
- `contract/` is shared with `services/telemetry`, so it imports only zod and its own files
- Events are saved in Postgres first. `lib/telemetry/platform.ts` passes them on to the event platform and marks
  them with `forwardedAt`; they wait while it's off
- `services/telemetry` is a separate package with its own `node_modules`, tests and CI job. Gateway → Redpanda →
  sink → ClickHouse, plus a simulator whose planted numbers (`src/simulator/world.ts`) the dashboards should find
- On a server, `services/telemetry/server/` adds HTTPS (Caddy) and restarts. The app's database can fill an empty platform
  again, so only the `daily` totals are backed up. CI runs everything with that setup
- Dashboards (`/admin/behaviour`) ask through `ask()` in `lib/behaviour/ask.ts`, which hides groups of under 5 real
  people from analysts. A new question needs: its shape in `contract/queries.ts`, its SQL in
  `services/telemetry/src/queries/`, a rule in `lib/behaviour/small-groups.ts`, and a slow recount in `recount.ts` that
  the end-to-end test compares it with
- Live processing is Flink SQL in `services/telemetry/flink/jobs.sql`, one job per dataset. Its results go through Kafka
  topics to the sink, never straight to a store. `npm --prefix services/telemetry run test:e2e:live` compares them with
  `src/e2e/recount-live.ts` while killing Flink. Changing the SQL starts the job with empty state
- Experiments: described in `contract/experiments.ts`, started and stopped in Postgres (`Experiment`), judged in
  `lib/experiments/`. Call `useExperiment(id)` in the component that differs, and mount it only when it's on screen. Only
  people with tracking on take part. When one is over, delete its losing version and its entry in the same change
- Predictions (`contract/predictions.ts`, `services/telemetry/src/queries/predictions.ts`) are trained by ClickHouse when
  asked, on older weeks, and tested on the latest two. Never learn from what the app itself caused: people who followed a
  tip are left out. The daily job copies the tips' weights to `ToolModel`, and `lib/telemetry/tips.ts` picks a tip
- "What to do next" (`lib/behaviour/suggestions.ts`) has to find every problem planted in the simulator and nothing else.
  A new part of the app worth suggesting goes in `contract/tools.ts`
- Anything new that is stored per person has to be deleted by the gateway's `erase` too (`PERSONAL_TABLES`, `now.forget`)

## Habits (`/app/habits`)

- For one person, about themselves. Off until they turn it on. Found by `userId`, never by tenant: partners share a tenant
- It must never reach usage tracking, `/admin`, the assistant or the workspace backup. `eslint.config.mjs` blocks imports both
  ways, `isPrivatePage()` keeps the tracker off the page, and `habits-stay-private.test.ts` checks both. So no `data-track` labels here
- `lib/habits/habits.ts` is pure and says "too early" until there's enough to go by. `store.ts` and `notes.ts` do the
  reading and writing. `HabitPeriod` keeps when it was on, so time it was off isn't taken for doing nothing

## Messages, Loading and Charts

- Never `window.confirm` or `alert` (ESLint stops them). `useMessages()` has `ask()` for what can't be undone, `say()` for a short
  message, and `removeWithUndo()`, which deletes a few seconds later: hide the item yourself and put it back in `restore`
- Every page under `/app` needs its own `loading.tsx` with the page's title, and `metadata.title`. `pages.test.ts` checks both
- Charts further down go in `<OnScroll>` and load through `next/dynamic`, so the charting code isn't in the page itself
- The demo can't save, so don't show what would: pass `canEdit={!isDemo}`
- A page with nothing to add up shows `<LinkBankFirst>` or `<LinkBrokerageFirst>` (`components/shared/link-first.tsx`), not $0.00
- To show the transactions behind a figure, link to `transactionsHref()`

## User Guides

`docs/guide/*.md` is the public documentation at `/docs`. Update the matching guide in the same change
as the feature, without being asked. The rules are in `AGENTS.md`, under "User guides must stay current".

## Development Notes

- Always run `npm run db:deploy` after pulling schema changes
- The `demo` tenant is public (no auth); `personal` tenants require a passkey
- `PlaidItem.status` is IDLE | SYNCING | ERROR | DISCONNECTED — avoid triggering syncs on ERROR items without re-auth.
  DISCONNECTED keeps the history but has no token; linking the bank again revives the same row (`lib/plaid/relink.ts`)
- Balance snapshots accumulate; they are never updated, only inserted
- The `raw` JSON column on `PlaidTransaction` and `BalanceSnapshot` preserves the original Plaid response
- `SyncRun` records are the primary debugging tool for failed syncs — check `errorCode` and `errorMessage`
- To test a page that needs signing in, use a browser's virtual passkey with `npm run auth:setup-link`. A
  session token from the database doesn't work: the cookie is signed. Tests use `lib/auth/software-passkey.ts`
- A page that throws shows `components/shared/error-page.tsx` (`error.tsx` in each part of the site); one that calls
  `notFound()` shows the nearest `not-found.tsx`. Neither ever shows an error's own message
- `Account`, `Session` and `VerificationToken` are left over from GitHub sign-in, for rolling back. Nothing uses them
- Transactions endpoint caps at 250 results — add pagination if needed
- `getDashboardData` loads all 6-month transactions into memory; fine for personal use, but note this if accounts grow large
