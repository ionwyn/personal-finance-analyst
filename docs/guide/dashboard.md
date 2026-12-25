---
title: Dashboard
category: Everyday money
order: 1
summary: Net worth, this month's money in and out, and anything that needs attention.
routes: /app
covers: src/components/features/dashboard/, src/components/features/insights/, src/lib/analytics.ts, src/lib/insights/, src/app/app/page.tsx
---

![The dashboard with demo data](/docs/dashboard.jpg)

## What you see

- **Net worth:** cash in your bank accounts, minus what you owe on cards and loans, plus your investments.
- **Income, spend and net cashflow:** this calendar month, compared with last month.
- **For you:** short notes worth acting on.
- **Charts:** income against spending and net worth over six months, and spending by category for the last week, 30 days or month so far.
- **Recent transactions, investments** and a few quick figures such as average daily spend and savings rate.

## For you

Each note comes from a fixed rule applied to your own data, not from an AI. Examples: a balance heading below your cushion, a connection that stopped updating, a budget that's over or on pace to be, a possible double charge, a bill that went up, a first visit to a merchant, a card near its limit, a savings goal reached or falling behind, bills due this week, and possible bills to confirm.

Dismissing a note hides it until the news changes. The demo doesn't allow dismissing.

## Where the data comes from

Bank and card transactions and balances from Plaid; holdings from SnapTrade. See [how totals are worked out](how-totals-work) for what counts as income and spending.

The net worth chart uses your recorded bank balances. Where there's no investment history for a day, investments are shown at today's value, and the chart says so.
