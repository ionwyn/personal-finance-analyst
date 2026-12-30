---
title: Accounts
category: Everyday money
order: 2
summary: Every linked bank, card and brokerage, with balances and connection status.
routes: /app/accounts
covers: src/app/app/accounts/, src/components/actions/, src/lib/plaid/, src/lib/snaptrade/
---

## What you see

Total assets, total debts and net worth, then each bank with its accounts, and each brokerage with its investment accounts, their value and the gain or loss on open positions.

An account in another currency shows its balance in Canadian dollars, with the bank's own figure below it. [How totals are worked out](how-totals-work#other-currencies) explains the rates.

## What you can do

- **Link a bank** through Plaid's secure window. Your bank password goes to Plaid and never to this app.
- **Add a brokerage** through SnapTrade. This works only in the owner's workspace, because the app has a single SnapTrade login.
- **Sync** to fetch the latest transactions and balances now. If a connection couldn't be synced, the page says so.
- **Re-authenticate** when a bank asks you to sign in again. Banks sometimes announce this about a week ahead. The bank then shows the day it stops updating, and so does the [dashboard](dashboard). Do it before then and nothing is missed. The app can also [send you a message](notifications) then, and again if the bank stops.
- **Reconnect** a brokerage that signed you out. Its figures stay as they were until you do. The accounts and their history carry on.
- **Choose accounts** to change which of a bank's accounts the app can read. It says **Add accounts** when the bank reports new ones. An account you leave out stays visible, but no longer counts in your totals. If you share it again later, turn it back on with **Track**.
- **Untrack** an account to leave it out of totals without deleting it.
- **Unlink** a connection. This deletes everything that came from it: accounts, balances and transactions
  for a bank; accounts, holdings, activity and [performance](portfolio) history for a brokerage, including
  history that was imported from a file. It can't be undone. If you only need to fix a connection, use
  **Re-authenticate** for a bank or **Reconnect** for a brokerage.
- Link a **disconnected** bank again. Banks are disconnected when someone [loses access](privacy-and-security#leaving), or when you take away the app's permission at the bank or at Plaid. The accounts you share again keep their history. Any you leave out stay visible, but no longer count in your totals.

Linking, reconnecting, choosing accounts and unlinking ask you to [confirm it's you](signing-in#confirming-its-you) with your passkey.

## Where the data comes from

Plaid for banks and cards, SnapTrade for brokerages. Besides manual syncs, the app syncs once a day, and Plaid can notify it when new transactions arrive. Banks often post transactions a day or two late.
