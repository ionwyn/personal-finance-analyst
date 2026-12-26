---
title: Transactions
category: Everyday money
order: 3
summary: Search, filter and export everything that went in or out.
routes: /app/transactions
covers: src/lib/analytics.ts, src/app/app/transactions/, src/components/features/transactions/, src/lib/transaction-export.ts
---

## What you can do

- Filter by **dates**, **category**, **account** and, under **More filters**, **amount**. The list starts with the last 30 days.
- **Search** by merchant, category or account.
- **Export CSV** of exactly what you've filtered to. In your own workspace, this asks you to [confirm it's you](signing-in#confirming-its-you).

The top of the page totals income, spending and the net for the rows shown. Long results are split into pages of 250.

## Why some rows are marked as excluded

Moving money between your own accounts, paying your card bill and sending money to savings aren't spending. Those rows stay visible but are left out of the totals. See [how totals are worked out](how-totals-work).

## Where the data comes from

Plaid. Merchant names and categories are Plaid's, and are sometimes wrong. A pending transaction can change or disappear once the bank posts it.
