---
title: Portfolio
category: Investing
order: 1
summary: Holdings, performance, income and cash put into your investment accounts.
routes: /app/portfolio, /app/portfolio/holdings, /app/portfolio/contribution, /app/portfolio/activity, /app/portfolio/performance
covers: src/app/app/portfolio/, src/components/features/investments/, src/lib/investments/, src/lib/fx/
---

## The five views

- **Overview:** total value in Canadian dollars, open gain or loss, and how it's split by type and currency.
- **Holdings:** every position, as a list or a heatmap, combined or by account, in its own currency or in Canadian dollars.
- **Contribution:** money you've deposited and withdrawn, by year and month.
- **Activity:** trades, dividends, fees and transfers.
- **Performance:** returns against the S&P 500 and TSX, risk figures, dividend income and coming earnings and ex-dividend dates.

Select a holding to open its [position page](position-pages).

## How returns are worked out

Gains and losses in the Overview and Holdings are on what you still hold. A [position page](position-pages) also counts the shares you've sold of something you still own.

The main figure under Performance is **time-weighted**: it removes the effect of adding or taking out money, so it can be compared with an index. The **money-weighted** figure reflects when you actually put money in. Both need enough history, and show a dash until they have it.

## Where the data comes from

- Accounts, holdings and activity: SnapTrade, from your brokerage.
- Price history and benchmarks: Yahoo Finance.
- US to Canadian dollar history: Bank of Canada. Current exchange rate: Twelve Data.

Holdings are only as fresh as your last sync.
