---
title: Accounts
category: Everyday money
order: 2
summary: Every linked bank, card and brokerage, with balances and connection status.
routes: /app/accounts
covers: src/app/app/accounts/, src/components/actions/, src/lib/plaid/, src/lib/snaptrade/
---

## What you see

Total assets, total debts and net worth, then each bank with its accounts, and each investment account with its value and the gain or loss on open positions.

## What you can do

- **Link a bank** through Plaid's secure window. Your bank password goes to Plaid and never to this app.
- **Add a brokerage** through SnapTrade. This works only in the owner's workspace, because the app has a single SnapTrade login.
- **Sync** to fetch the latest transactions and balances now.
- **Re-authenticate** when a bank asks you to sign in again.
- **Untrack** an account to leave it out of totals without deleting it.
- **Unlink** a connection. Unlinking a bank deletes its accounts, balances and transactions from the app.
  Unlinking a brokerage removes its accounts, holdings and activity list, but the copy of its history
  used to work out [performance](portfolio) is kept.

Linking and unlinking ask you to [confirm it's you](signing-in#confirming-its-you) with your passkey.

## Where the data comes from

Plaid for banks and cards, SnapTrade for brokerages. Besides manual syncs, the app syncs once a day, and Plaid can notify it when new transactions arrive. Banks often post transactions a day or two late.
