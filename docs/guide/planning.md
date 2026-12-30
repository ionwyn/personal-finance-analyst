---
title: Planning
category: Planning ahead
order: 3
summary: Forecast your balance, pay off debt and see how savings could grow.
routes: /app/plan
covers: src/app/app/plan/, src/components/features/plan/, src/lib/planning/
---

These are estimates from your own numbers, not financial advice.

![The planning page with demo data](/docs/planning.jpg)

## Financial health

A score out of 100 made of four simple checks: months of spending held in cash, share of income you keep, how much of your card limits you use, and whether chequing stays covered for 60 days. The share you keep is measured over your last full months, up to six, and the check says how many. A check with no data is left out.

## Cash forecast

Where your chequing balance is heading over 30, 60 or 90 days. It starts with today's balance, adds paydays (as set under [Settings](settings), or worked out from past deposits), subtracts bills on their dates and spreads everyday spending across the days. Card purchases count on the day you make them. The shaded band shows how far it could drift if your spending varies as usual.

A bill you've already paid isn't subtracted again. That goes by the same payments as **Bills this cycle** on [Pay Cycles](pay-cycles), so if a paid bill still shows up, settle it there. A bill marked **payment pending** is paid, but your bank hasn't taken the money from your balance yet. A bill that's **due today** or **was due** earlier in this pay cycle counts as money that leaves tomorrow.

**Can I afford it?** Enter a price to see what it does to the forecast.

## Debt payoff

Enter each debt's interest rate and minimum payment, from your statement, then compare **avalanche** (highest rate first, least interest), **snowball** (smallest balance first) and paying only the minimum.

## Long term

Shows when your investments might cover your yearly spending. It runs 800 possible market paths around your expected return, with yearly swings of about 12%, and shows everything in today's money. Taxes, fees and pensions aren't included.

## Where the data comes from

Balances and transactions from Plaid, investments from SnapTrade, and the bills and assumptions you enter.
