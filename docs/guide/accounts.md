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

An account in another currency shows its balance in Canadian dollars, with the bank's own figure below it. [How totals are worked out](how-totals-work#other-currencies) explains the rates.

## What you can do

- **Link a bank** through Plaid's secure window. Your bank password goes to Plaid and never to this app.
- **Add a brokerage** through SnapTrade. This works only in the owner's workspace, because the app has a single SnapTrade login.
- **Sync** to fetch the latest transactions and balances now.
- **Re-authenticate** when a bank asks you to sign in again. The app can [tell you](notifications) when that happens.
- **Untrack** an account to leave it out of totals without deleting it.
- **Unlink** a connection. This deletes everything that came from it: accounts, balances and transactions
  for a bank; accounts, holdings, activity and [performance](portfolio) history for a brokerage, including
  history that was imported from a file. It can't be undone. If you only need to fix a connection, use
  **Re-authenticate** instead for a bank.
- Link a **disconnected** bank again. Banks are disconnected when someone [loses access](privacy-and-security#leaving). The accounts you share again keep their history. Any you leave out stay visible, but no longer count in your totals.

Linking and unlinking ask you to [confirm it's you](signing-in#confirming-its-you) with your passkey.

## Where the data comes from

Plaid for banks and cards, SnapTrade for brokerages. Besides manual syncs, the app syncs once a day, and Plaid can notify it when new transactions arrive. Banks often post transactions a day or two late.
