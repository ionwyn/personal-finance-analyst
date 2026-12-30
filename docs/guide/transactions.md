---
title: Transactions
category: Everyday money
order: 3
summary: Search, filter and export everything that went in or out.
routes: /app/transactions
covers: src/lib/analytics.ts, src/app/app/transactions/, src/components/features/transactions/, src/lib/transaction-export.ts, src/lib/spending/recategorize.ts, src/app/api/transactions/
---

## What you see

Your transactions day by day, newest first, with what you spent each day. Money that came in is green. A small label marks what's still **pending**, and money you only moved, such as a **transfer** or **card payment**.

The day is when the bank recorded the transaction. If you paid earlier, the row says when.

## What you can do

- Filter by **dates**, **category**, **account** and, under **More filters**, **amount**. The list starts with the last 30 days. **Category** offers every category that the other filters match, on any page.
- **Search** by merchant, category or account, as they're written on the page. Press **/** to go straight to the search box.
- **Export CSV** of exactly what you've filtered to. `amount` is what your bank said, in its own currency, and `amount_cad` is what the app adds up. In your own workspace, this asks you to [confirm it's you](signing-in#confirming-its-you).
- **Change a category** by pressing it. See below.

The top of the page totals income, spending and the net for the rows shown. Long results are split into pages of 250.

## Changing a category

Press a transaction's category and pick another, or choose **New category…** to make your own, such as Kids or Pets.

- By default, only that transaction changes.
- Tick **Everything at…** to change all purchases from that merchant, past and new, and refunds of them. For money you received, it says **All money from…** instead. Transactions you changed one by one keep what you picked.
- **Go back to the bank's** undoes a change. With the box ticked, it does so for the whole merchant.

A category also decides what counts. Move a rent transfer to **Rent and utilities** and it becomes spending. Move a purchase to **Transfer out** and it no longer is. Your totals, budgets, charts and pay cycles follow, and new transactions from the bank don't undo it.

Manage your own categories and merchants under [Settings](settings).

## Why some rows aren't counted

Moving money between your own accounts, paying your card bill and sending money to savings aren't spending. Those rows stay visible but are left out of the totals. See [how totals are worked out](how-totals-work).

## Where the data comes from

Plaid. Merchant names and categories are Plaid's unless you changed them, and are sometimes wrong. A pending transaction can change or disappear once the bank posts it.
