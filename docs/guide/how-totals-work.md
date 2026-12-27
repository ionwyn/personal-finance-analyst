---
title: How totals are worked out
category: Your data
order: 1
summary: What counts as income, spending, savings or a transfer.
routes:
covers: src/lib/spending/, src/lib/cycles/classify.ts, src/lib/fx/cad.ts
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

The quickest fix is to [change the category](transactions#changing-a-category) of a transaction, or of everything from that merchant. That beats everything below.

Otherwise the app uses Plaid's categories plus your own rules. Under **Settings** you can name your **income sources**, **where you save** and **payments that aren't spending**. Each is recognised by words that show on your statement.

Removed transactions and accounts you've untracked aren't counted.

## Other currencies

Every total is in Canadian dollars. Money in another currency is converted before it's added up, with the Bank of Canada's daily rate:

- **Transactions** use the rate of their own day, so past months don't change when the dollar does.
- **Balances** use the latest rate when they were last synced.

What your bank said stays visible under the converted figure, on **Accounts**, **Transactions** and the dashboard. Hold the pointer over it to see the rate.

There are rates for 23 currencies, including US dollars, euros and pounds. Anything else, such as cryptocurrency, shows **not counted** and stays out of every total.
