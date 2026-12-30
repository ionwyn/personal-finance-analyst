---
title: Budgets and goals
category: Planning ahead
order: 2
summary: Monthly limits for categories and targets to save towards.
routes: /app/budgets
covers: src/app/app/budgets/, src/components/features/budgets/, src/lib/budgets/
---

## Budgets

Give a category a monthly limit. [Your own categories](transactions#changing-a-category) can have one too. The bar shows what you've spent so far and warns you as you get close (85% by default) and when you go over. You can change both levels with **Alert thresholds**.

To change a limit, press its amount, type a new one and press **Enter**. **Escape** leaves it as it was.

## Savings goals

Set a target and dates. You may see a few names to pick from: the app is [trying that out](privacy-and-security) with some people. A goal can be tracked in one of two ways:

- **Automatically**, from transfers to a place you save to, such as your brokerage. Add those under **Settings → Categories & Rules**.
- **By hand**, where you update the saved amount yourself.

Several goals can track the same place. Each transfer then counts for one goal only: the one due soonest fills up first, then the next. Money you take back out comes off in the opposite order.

## Where the data comes from

Spending comes from your Plaid transactions, counted the same way as everywhere else. Automatic goals add up transfers that match the destination since the goal's start date, less what came back from it. Interest and other income from there doesn't count as money coming back. They track money moved, not what it's worth today.
