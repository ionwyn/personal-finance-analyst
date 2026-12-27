---
title: Where data comes from
category: Your data
order: 2
summary: Every outside service the app uses, and what for.
routes:
covers: src/lib/market-data/, src/lib/plaid/, src/lib/snaptrade/, src/lib/valafi/, src/lib/fx/
---

| Service                 | Used for                                        | What it receives                                                                                     |
| ----------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Plaid                   | Bank and card accounts, balances, transactions  | Your bank sign-in (in Plaid's own window)                                                            |
| SnapTrade               | Brokerage accounts, holdings, activity          | Your brokerage sign-in (in SnapTrade's own window)                                                   |
| Yahoo Finance           | Quotes, price history, fundamentals, news       | Ticker symbols                                                                                       |
| Finnhub                 | Earnings, analyst ratings, insider trades       | Ticker symbols                                                                                       |
| Financial Modeling Prep | Annual financial statements                     | Ticker symbols                                                                                       |
| SEC EDGAR               | Company filings                                 | Ticker symbols and the operator's email address                                                      |
| Vala-Fi                 | Supply chain relationships                      | Company tickers. With [monitoring](supply-chain) on, also each top holding's share of your portfolio |
| FRED                    | US economic series and yields                   | Series names                                                                                         |
| Statistics Canada       | Canadian economic figures                       | Series names                                                                                         |
| Bank of Canada          | Daily exchange rates                            | Currency and dates                                                                                   |
| Twelve Data             | Exchange rate for investments, security logos   | Currency pair, or which logo                                                                         |
| Ollama                  | Local assistant model                           | Stays on the app's machine                                                                           |
| OpenAI (optional)       | Cloud assistant                                 | Your question and supporting figures                                                                 |
| Vercel                  | Page views and speed, if you agreed to tracking | Which kinds of page you open                                                                         |
| Your browser's maker    | Passing on notifications, if you turned them on | A message it can't read, and which browser it's for                                                  |
| PostHog (optional)      | Usage events, if you agreed to tracking         | Which features were used                                                                             |

Signing in uses no outside service. If your device syncs passkeys, that's between you and Apple, Google or whoever keeps them.

The SEC asks every program that reads EDGAR to say who to contact, so the first address in `ADMIN_EMAILS` goes with those requests.

Market sources don't receive your name or balances, but a list of symbols can still hint at what you hold.

SnapTrade works only in the owner's workspace, because the app has a single SnapTrade login.

## How fresh it is

Banks and brokerages: once a day, plus whenever you press **Sync**, and right after you link or reconnect one. Plaid also tells the app when a bank has new transactions or accounts, or wants you to sign in again. Market quotes: about 15 minutes. Economic series: about 12 hours. Company research is saved for longer to stay within free limits. See [Sync Health](sync-health).

The demo's bank and brokerage records are made up, and are rebuilt every day so they stay current.
