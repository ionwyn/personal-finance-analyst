---
title: Privacy and security
category: Your data
order: 5
summary: What is stored, what leaves the app and what it can never do.
routes:
covers: src/lib/security/, src/lib/telemetry/, src/proxy.ts, src/lib/auth.ts, src/lib/tenant.ts, src/lib/access/, src/app/admin/, src/app/(legal)/
---

## What the app can't do

It can't move money, trade, change your accounts or see your bank password. Access through Plaid and SnapTrade is for reading.

## Where your data is kept

In the app's own database. Bank access keys are encrypted before they're stored. The demo is a separate workspace with sample data.

## Who can see it

Signing in takes a GitHub account with an email address that the owner has approved and GitHub has verified. People listed in the app's `ADMIN_EMAILS` setting share the owner's workspace, which suits a partner. Anyone added on the **Team** page gets their own empty workspace. They can't see the owner's finances, and the owner can't see theirs in the app.

The Team page is under **Admin**, which only appears for people with a role that opens it:

| Role    | Can do                                                              |
| ------- | ------------------------------------------------------------------- |
| Member  | Use the app in their own workspace                                  |
| Analyst | Also open Admin, where dashboards about how the app is used will be |
| Admin   | Also add, change and remove members and analysts                    |
| Owner   | Also add, change and remove admins and other owners                 |

Removing someone signs them out straight away, but keeps their workspace's data. Every change is listed on the Team page. Whoever runs the app can still reach its database directly.

## What leaves it

The services listed in [Where data comes from](data-sources) receive what they need to answer. The assistant sends nothing out unless you choose the cloud model.

## Usage analytics

The app records which features are used and how fast pages load, in its own database, to guide improvements. It doesn't record amounts, merchants or what you type, and you can turn it off under **Settings → Data & Account**. The person running the app can also send a copy to PostHog.

## Taking your data with you

**Settings → Data & Account** exports transactions as CSV and other data as JSON.

See also the [privacy policy](/privacy) and [security overview](/security).
