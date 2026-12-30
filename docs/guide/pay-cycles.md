---
title: Pay Cycles
category: Planning ahead
order: 1
summary: What's safe to set aside before your next payday, after bills and card debt.
routes: /app/cycles, /app/cycles/history
covers: src/app/app/cycles/, src/components/features/cycles/, src/lib/cycles/
---

A pay cycle runs from one payday to the day before the next.

## When you're paid

Say so under [Settings](settings): weekly, every two weeks, twice a month or monthly. For the last two you pick the dates, such as the 15th and the last day of the month, and what happens when one falls on a weekend: the Friday before, the Monday after, or that same day. Settings shows your next three paydays, so you can check them. Public holidays aren't taken into account.

If you change this later, **past cycles are redrawn to match**. Transactions and savings you noted move by their date. Bills you marked as paid stay paid for the dates they were due.

## What you see

- **Safe to save:** what you could move to savings right now.
- Income received, automatic savings and spending so far this cycle.
- **Bills this cycle:** what's set aside for each bill, and whether it's paid.
- A daily budget for the days left, and how spending compares with last cycle.

## How safe to save is worked out

> Bank balances − pending purchases − money set aside for bills − card balance − your safety buffer

If that comes out below zero, it shows zero and tells you how much you're short. Until you link a bank account, there's nothing to work out, so the page asks you to link one.

**Setting money aside:** a bill that's due this cycle is reserved in full, once for each time it's due. A bill that's due later builds up a share each cycle until then. Once a payment arrives, only what's still to be paid stays reserved.

**Not seen yet** means a bill was due and no payment with its words has arrived. If you paid it another way, settle it.

**Paying early or late:** a payment made just before or after payday counts for the due date it's closest to. So rent you pay on the 30th for the 1st isn't asked for again when the next cycle starts, and nothing is set aside for it. This needs a payment between half and double the bill's amount.

[Planning](planning) and the [calculator](calculator) go by the same payments.

## What you can do

- **Note money you moved to savings.** From the day before your next payday, the page asks. The app can't move money, so do it in your bank's app first. When the transfer arrives from your bank, it replaces the note.
- **Settle** a bill you paid another way, by linking the transaction or marking it paid.
- Look at earlier cycles under **History**: income, savings, spending and what was left at the end of each.
- Set your paydays, buffer and bills under [Settings](settings).

## Where the data comes from

Balances and transactions from Plaid; bills and rules you entered or confirmed. A wrong payday or a missing bill makes the figure wrong, so check those first.
