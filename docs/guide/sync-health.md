---
title: Sync Health
category: Your data
order: 3
summary: Whether your connections are updating, and what went wrong if not.
routes: /app/sync
covers: src/app/app/sync/, src/components/features/sync/, src/lib/sync/, src/app/api/jobs/
---

## What you see

Each bank and brokerage with its status, last sync and success rate over 14 days, followed by the most recent runs and any error. It also shows today's Vala-Fi allowance.

## When something needs attention

- **A bank asks you to sign in again, now or by a certain day:** use **Re-authenticate**. The app can [send you a message](notifications) once a bank has stopped.
- **A brokerage signed you out:** use **Reconnect**. Its history stays.
- **A failed run:** try **Sync** again later. Banks have outages.
- **Disconnected:** the bank was unlinked when your access was taken away, or you took back the permission yourself. Link it again on [Accounts](accounts) and its history carries on.
- **Skipped:** another sync for that connection ran within the last 15 minutes.

## Automatic syncing

A scheduled job syncs banks and brokerages once a day. A connection that fails does not stop the others. When there are too many banks to sync in one go, the job carries on in parts. A bank it still does not reach goes first the next day. Plaid can also tell the app when new transactions are ready, or when a bank needs you to sign in again.

Whoever runs the app can have each scheduled job report to an outside monitor, which emails them when a job fails or does not run.

The public demo syncs nothing. Its made-up data is rebuilt once a day instead, so the dates stay current.
