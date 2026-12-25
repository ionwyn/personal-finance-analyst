---
title: How totals are worked out
category: Your data
order: 1
summary: What counts as income, spending, savings or a transfer.
routes:
covers: src/lib/spending/, src/lib/cycles/classify.ts
---

Every page sorts transactions the same way, so a month adds up to the same figure everywhere.

| Kind                   | Examples                                   | Counted as |
| ---------------------- | ------------------------------------------ | ---------- |
| Spending               | Shops, restaurants, bills                  | Spending   |
| Income                 | Pay, interest, dividends paid to your bank | Income     |
| Savings                | Moves to savings or investment accounts    | Neither    |
| Card and loan payments | Paying your card bill                      | Neither    |
| Transfers              | Between your own accounts                  | Neither    |

Card purchases count when you make them, which is why paying the card isn't counted again.

## When it guesses wrong

The app uses Plaid's categories plus your own rules. Under **Settings** you can name your **income sources**, **savings destinations** and **settlement patterns** (payments that shouldn't count), matched on the merchant name.

Removed transactions and accounts you've untracked aren't counted.
