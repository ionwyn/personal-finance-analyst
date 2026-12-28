---
title: Dashboard
category: Everyday money
order: 1
summary: Net worth, this month's money in and out, and anything that needs attention.
routes: /app
covers: src/components/features/dashboard/, src/components/features/setup/, src/lib/setup/, src/components/features/insights/, src/lib/analytics.ts, src/lib/insights/, src/lib/telemetry/tips.ts, src/app/app/page.tsx
---

![The dashboard with demo data](/docs/dashboard.jpg)

## Getting set up

A new workspace starts with four steps:

1. **Link the account you're paid into.** The first transactions can take a few minutes to arrive.
2. **Say when you're paid.** If your deposits show a pattern, it's filled in for you to check. If the bank files your pay as a transfer, saying yes also adds it as an income source, so it counts as income.
3. **Add your regular bills.** The app offers the ones it spotted. Rent paid by transfer or cheque usually has to be added by hand.
4. **Choose a safety buffer**, and the day your card payment is due if you linked a card.

It ends with what's [safe to save](pay-cycles) today. **Hide this** closes the steps for good. Everything in them can be changed under [Settings](settings).

## What you see

- **Net worth**, the largest figure: cash in your bank accounts, minus what you owe on cards and loans, plus your investments. The percentage compares it with 30 days ago. The line beside it covers the last six months, and the amber bar at its end is today.
- **Income, spent and left over:** this calendar month so far, compared with the same days of last month. On the 9th, that's the first nine days of each.

  Press one of these figures to see the transactions behind it. Net worth opens your accounts.

- **For you:** short notes worth acting on. When a budget is over, its bar shows in red how much of the spending is past the limit.
- **New to you:** sometimes, one part of the app you haven't opened yet.
- **Charts:** income against spending and net worth over six months, and spending by category for the last week, 30 days or month so far. Press a category to see its transactions. Amber always marks today or the current month.
- **Recent transactions, investments** and a few quick figures, such as average daily spend and how much of this month's income you've kept so far.

Each part appears as soon as its own numbers are ready, so a slow brokerage doesn't hold up the rest.

Everything is in Canadian dollars. Amounts in another currency are [converted first](how-totals-work#other-currencies).

## For you

Each note comes from a fixed rule applied to your own data, not from an AI. Examples: a balance heading below your cushion, a bank or brokerage that stopped updating or is about to, a bank with accounts that aren't here yet, a budget that's over or on pace to be, a possible double charge, a bill that went up, a first visit to a merchant, a card near its limit, a savings goal reached or falling behind, bills due this week, and possible bills to confirm.

A possible double charge means the same shop took the same amount from the same account on the same day or the day after. The app waits until both charges are final, because banks often drop one of two pending ones.

A few of these can also reach you as [notifications](notifications) when the app is closed. Dismissing a note hides it until the news changes. The demo doesn't allow dismissing.

## New to you

A tip about one part of the app you've never opened. It only appears if you turned [usage tracking](privacy-and-security#usage-tracking) on, since it goes by the pages you've opened, and not before you've used the app for a week. While the app is trying out tips, half the people see them.

The app suggests what you're most likely to start using. That comes from what people who use the same pages went on to open, or from what's most popular while there's too little to tell.

Close the tip and you won't get any more. To get them back, turn usage tracking off and on again.

## Where the data comes from

Bank and card transactions and balances from Plaid; holdings from SnapTrade. See [how totals are worked out](how-totals-work) for what counts as income and spending.

The net worth chart uses your recorded bank balances. Where there's no investment history for a day, investments are shown at today's value, and the chart says so.
