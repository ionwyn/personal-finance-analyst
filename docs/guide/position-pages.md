---
title: Position pages
category: Investing
order: 2
summary: Everything about one holding: your results, then the company.
routes: /app/portfolio/[symbol]
covers: src/app/app/portfolio/[symbol]/, src/components/features/positions/, src/components/features/symbols/
---

## Your side of it

Quantity, average cost, gain or loss, dividends received, fees, how much of your portfolio it is, which accounts hold it, and its trades.

**Total return** adds up four things: the gain or loss on what you still hold, the gain or loss on what you've sold, dividends, and fees and taxes. The percentage is of everything you paid, for the shares you still hold and the ones you sold.

A sale is compared with your average cost in that account at the time, in Canadian dollars. Splits and moves between your own accounts are taken into account. When your brokerage's history doesn't show what the sold shares cost, **Realized P&L** stays empty and the total leaves them out. That happens when the history starts too late, or when shares came from an account the app can't see. For your taxes, use your brokerage's own slips.

## The company

Price chart with your cost, valuation and growth figures, analyst targets and ratings, dividend history, SEC filings, news and coming dates. **Load supply chain** shows its [suppliers and customers](supply-chain).

Where a source has nothing for one security, the section says so. **Data freshness** shows how old each part is.

The **bull, base and bear cases** and **AI insights** sections are placeholders that aren't active yet.

## Where the data comes from

Your figures come from SnapTrade. Company data comes from Yahoo Finance, Finnhub, Financial Modeling Prep and SEC EDGAR. Some of it exists only for US-listed companies, so Canadian listings and funds often show less.

The price at the top is a **delayed market quote**. The holdings list uses the price from your last brokerage sync, so the two can differ. When a new quote can't be had, you see the last one.

This is third-party information, not advice.
