---
title: Supply Chain
category: Investing
order: 4
summary: Who a company buys from, sells to and competes with.
routes: /app/supply-chain, /app/supply-chain/explorer, /app/supply-chain/path
covers: src/app/app/supply-chain/, src/components/features/supply-chain/, src/lib/valafi/, src/app/api/valafi/
---

## What you can do

- **Company explorer:** a company's suppliers, customers and competitors.
- **Pathfinder:** how two companies are connected.
- **Portfolio monitoring:** register your top holdings to find suppliers they share and new or removed relationships. You start this yourself.

## Where the data comes from

[Vala-Fi](https://valafi.dev), which extracts relationships from SEC filings. Only US-listed companies are covered, and it may be incomplete or out of date.

## Daily limits

The free plan allows 50 requests and **10 different companies a day**. A meter shows what's left, the app asks before you use the last few, and anything already looked up is reused for free. Without a Vala-Fi key, only previously saved results show. The public demo leaves this page out, because every visitor would use up the same limit.
