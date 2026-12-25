---
title: Privacy and security
category: Your data
order: 5
summary: What is stored, what leaves the app and what it can never do.
routes:
covers: src/lib/security/, src/lib/telemetry/, src/proxy.ts, src/lib/auth.ts, src/app/(legal)/
---

## What the app can't do

It can't move money, trade, change your accounts or see your bank password. Access through Plaid and SnapTrade is for reading.

## Where your data is kept

In the app's own database. Bank access keys are encrypted before they're stored. Your private workspace needs a GitHub sign-in from an approved email address. The demo is a separate workspace with sample data.

## What leaves it

The services listed in [Where data comes from](data-sources) receive what they need to answer. The assistant sends nothing out unless you choose the cloud model.

## Usage analytics

The app records which features are used and how fast pages load, in its own database, to guide improvements. It doesn't record amounts, merchants or what you type, and you can turn it off under **Settings → Data & Account**. The person running the app can also send a copy to PostHog.

## Taking your data with you

**Settings → Data & Account** exports transactions as CSV and other data as JSON.

See also the [privacy policy](/privacy) and [security overview](/security).
