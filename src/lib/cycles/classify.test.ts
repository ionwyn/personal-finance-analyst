import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { classifyTransaction, type ClassifyContext } from "@/lib/cycles/classify";

function ctx(partial: Partial<ClassifyContext> = {}): ClassifyContext {
  return {
    savingsDestinations: [],
    settlementPatterns: [],
    incomeSources: [],
    employerMerchantPattern: null,
    ...partial,
  };
}

describe("classifyTransaction", () => {
  it("flags savings destination matches on debits", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(250), merchantName: "Wealthsimple" },
      ctx({ savingsDestinations: [{ id: "s1", matchPattern: "WEALTHSIMPLE", active: true }] })
    );
    expect(result.txnType).toBe("savings");
  });

  it("does not flag savings on credits even if merchant matches", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(-250), merchantName: "Wealthsimple" },
      ctx({ savingsDestinations: [{ id: "s1", matchPattern: "WEALTHSIMPLE", active: true }] })
    );
    expect(result.txnType).toBe("expense");
  });

  it("savings precedence over settlement", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(250), merchantName: "Wealthsimple Visa Payment" },
      ctx({
        savingsDestinations: [{ id: "s1", matchPattern: "WEALTHSIMPLE", active: true }],
        settlementPatterns: [{ id: "p1", matchPattern: "VISA PAYMENT", active: true }],
      })
    );
    expect(result.txnType).toBe("savings");
  });

  it("flags settlement when no savings match", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(1500), merchantName: "TD Visa Payment" },
      ctx({ settlementPatterns: [{ id: "p1", matchPattern: "TD VISA PAYMENT", active: true }] })
    );
    expect(result.txnType).toBe("settlement");
  });

  it("flags income on credits when employer matches", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(-2840), merchantName: "Acme Payroll" },
      ctx({ employerMerchantPattern: "ACME" })
    );
    expect(result.txnType).toBe("income");
  });

  it("flags income for any matching income source (multiple sources)", () => {
    const context = ctx({
      incomeSources: [
        { id: "i1", matchPattern: "ACME PAYROLL", active: true },
        { id: "i2", matchPattern: "SIDE GIG", active: true },
      ],
    });
    expect(
      classifyTransaction(
        { amount: new Prisma.Decimal(-2840), merchantName: "Acme Payroll Deposit" },
        context
      ).txnType
    ).toBe("income");
    expect(
      classifyTransaction(
        { amount: new Prisma.Decimal(-600), merchantName: "Side Gig LLC" },
        context
      ).txnType
    ).toBe("income");
  });

  it("ignores inactive income sources", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(-600), merchantName: "Side Gig LLC" },
      ctx({
        incomeSources: [{ id: "i2", matchPattern: "SIDE GIG", active: false }],
      })
    );
    expect(result.txnType).toBe("expense");
  });

  it("counts a named source whatever day it arrives, such as a second job or a bonus", () => {
    const bonus = { amount: new Prisma.Decimal(-2840), merchantName: "Acme Payroll" };
    const source = { id: "i1", matchPattern: "ACME PAYROLL", active: true };
    expect(classifyTransaction(bonus, ctx({ incomeSources: [source] })).txnType).toBe("income");
    expect(classifyTransaction(bonus, ctx({ employerMerchantPattern: "ACME" })).txnType).toBe(
      "income"
    );
  });

  it("flags Plaid salary credits as income even when the employer pattern changed", () => {
    const result = classifyTransaction(
      {
        amount: new Prisma.Decimal(-2840),
        merchantName: "Legacy Payroll",
        categoryPrimary: "INCOME",
        categoryDetailed: "INCOME_SALARY",
      },
      ctx({ employerMerchantPattern: "ACME" })
    );
    expect(result.txnType).toBe("income");
  });

  it("falls back to expense type", () => {
    const result = classifyTransaction(
      { amount: new Prisma.Decimal(7), merchantName: "Unknown Merchant" },
      ctx()
    );
    expect(result.txnType).toBe("expense");
  });
});
