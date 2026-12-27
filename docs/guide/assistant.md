---
title: Assistant
category: Everyday money
order: 6
summary: Ask about your money in plain words and get answers from your own figures.
routes: /app/assistant
covers: src/app/app/assistant/, src/components/features/assistant/, src/lib/assistant/, src/app/api/assistant/
---

## What you can ask

Questions like "How much did I spend this month?", "Show transactions over $200 last month", "Can I afford a $500 purchase next week?" or "Which investment is up the most?". It can cover budgets, pay cycles, bills, savings goals, the cash forecast, debt payoff and your investments.

## What you can change

- **Fact** or **Reasoning** style of answer.
- **Local** or **Cloud** model. Cloud can also be allowed to search the web.
- Rate an answer with thumbs up or down. Only the rating and which model answered are kept.

## How it answers

The app does all the arithmetic. The model only reads the figures it's given and puts them into words, and it sees at most 50 transaction rows for a question. After an answer, the app checks that every amount and percentage in it appears in that data. This catches invented numbers, but not a real number used in the wrong way, so check anything important.

**The check doesn't run when web search is on**, because figures from the web aren't in your data.

## Where your data goes

- **Local** (the default) uses a model running through [Ollama](https://ollama.com) on the machine that runs the app. Nothing is sent elsewhere.
- **Cloud** sends the question and the supporting figures to OpenAI. That can include merchant names, amounts and
  account names from the rows used. Email addresses, phone numbers and long account numbers are removed first.

Cloud answers cost money, so each person gets 50 a day, or another number chosen by whoever runs the app. Your day starts with your first question, and a question that gets no answer isn't counted. Local has no limit.

The assistant needs one of those two to be set up, so it may not answer on the public demo. It isn't a financial adviser.
