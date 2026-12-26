---
title: Pay Cycles
category: Planning ahead
order: 1
summary: What's safe to set aside before your next payday, after bills and card debt.
routes: /app/cycles, /app/cycles/history
covers: src/app/app/cycles/, src/components/features/cycles/, src/lib/cycles/
---

A pay cycle runs from one payday to the day before the next.

## What you see

- **Safe to save:** what you could move to savings right now.
- Income received, automatic savings and spending so far this cycle.
- **Bills this cycle:** what's set aside for each bill, and whether it's paid.
- A daily budget for the days left, and how spending compares with last cycle.

## How safe to save is worked out

> Bank balances − pending purchases − money set aside for bills − card balance − your safety buffer

If that comes out below zero, it shows zero and tells you how much you're short. Until you link a bank account, there's nothing to work out, so the page asks you to link one.

**Setting money aside:** a bill that's due this cycle is reserved in full. A monthly or yearly bill that's due later builds up a share each cycle until then.

## What you can do

- **Note money you moved to savings.** From the day before your next payday, the page asks. The app can't move money, so do it in your bank's app first. When the transfer arrives from your bank, it replaces the note.
- **Settle** a bill you paid another way, by linking the transaction or marking it paid.
- Look at earlier cycles under **History**: income, savings, spending and what was left at the end of each.
- Set your payday, pay frequency, buffer and bills under [Settings](settings).

## Where the data comes from

Balances and transactions from Plaid; bills and rules you entered or confirmed. A wrong payday or a missing bill makes the figure wrong, so check those first.
