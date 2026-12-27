// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { globSync } from "node:fs";
import path from "node:path";
import { isValidElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  process.env.APP_URL = "https://finance.example.test";
  process.env.PASSKEY_DOMAIN = "finance.example.test";
  process.env.TOKEN_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
  process.env.AUTH_SECRET = "only-for-tests-only-for-tests-only-for-tests";
  return url;
});

const library = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/auth", () => ({ getAuth: () => ({ api: library }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));

import { prisma } from "@/lib/prisma";

import { readStructure } from "./fill-tables";
import {
  deleteEveryone,
  leaks,
  personWithEverything,
  stranger,
  SYMBOL,
  type Person,
} from "./people";

type Search = Record<string, string>;

/** Pages for someone signed in, and what to add to the address to see something of theirs. */
const PERSONAL: Record<string, Search | "nothing of theirs"> = {
  "app/accounts": {},
  "app/assistant": "nothing of theirs",
  "app/budgets": {},
  "app/calculator": {},
  "app/calendar": {},
  "app/cycles": {},
  "app/cycles/history": {},
  "app/habits": {},
  "app/markets": "nothing of theirs",
  "app/markets/insiders": "nothing of theirs",
  "app/markets/intel": {},
  "app/plan": {},
  "app/portfolio": {},
  "app/portfolio/[symbol]": {},
  "app/portfolio/activity": {},
  "app/portfolio/contribution": "nothing of theirs",
  "app/portfolio/holdings": {},
  "app/portfolio/performance": {},
  "app/recap": {},
  "app/search": { q: "PlaidTransaction" },
  "app/settings": {},
  "app/spending-insight": {},
  "app/supply-chain": {},
  "app/supply-chain/explorer": {},
  "app/supply-chain/path": {},
  "app/sync": {},
  "app/transactions": {},
  app: { home: "1" },
};

const APP = path.resolve(__dirname, "../../app");
const pages = globSync("**/page.tsx", { cwd: APP }).map((file) => path.dirname(file));

/**
 * Everything a page would send to the browser: the text on it, and all that's handed to its
 * components, shown or not. Server components are run. The ones for the browser can't be
 * here, but what they're given is what would leak, and that's already in hand by then.
 */
async function contents(node: ReactNode | Promise<ReactNode>, found: string[] = []) {
  const value = await node;
  if (Array.isArray(value)) {
    for (const child of value) await contents(child, found);
  } else if (isValidElement<Record<string, unknown>>(value)) {
    for (const prop of Object.values(value.props)) await contents(prop as ReactNode, found);
    if (typeof value.type === "function") {
      const component = value.type as (props: unknown) => ReactNode;
      let made: ReactNode = null;
      try {
        made = await component(value.props);
      } catch (error) {
        // A hook, so this one is for the browser.
        if (!/reading 'use|app router/.test(String(error))) throw error;
      }
      await contents(made, found);
    }
  } else if (value !== null && typeof value === "object") {
    found.push(
      JSON.stringify(value, (_key, inner) =>
        isValidElement(inner) ? undefined : typeof inner === "bigint" ? String(inner) : inner
      ) ?? ""
    );
  } else if (typeof value === "string" || typeof value === "number") {
    found.push(String(value));
  }
  return found;
}

/** A page as someone would get it, or where it sent them instead. */
async function open(page: string, search: Search, who: Person["signedIn"] | null) {
  library.getSession.mockResolvedValue(who);
  const { default: Page } = await import(/* @vite-ignore */ path.join(APP, `${page}.tsx`));
  try {
    const props = {
      params: Promise.resolve({ symbol: SYMBOL, slug: "accounts" }),
      searchParams: Promise.resolve(search),
    };
    return (await contents(Page(props))).join("\n");
  } catch (error) {
    const { digest } = error as { digest?: string };
    if (digest?.startsWith("NEXT_")) return digest;
    throw error;
  }
}

const signedInOnly = (page: string) => page === "app" || page.startsWith("app/");

it("knows every page for people who are signed in", () => {
  expect(Object.keys(PERSONAL).sort()).toEqual(pages.filter(signedInOnly).sort());
});

describe.skipIf(!databaseUrl)("one person's data, on another's pages", () => {
  let anna: Person;

  beforeAll(async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@isolation.test");
    vi.spyOn(console, "error").mockImplementation(() => {});
    anna = await personWithEverything(await readStructure());
  }, 60_000);

  afterAll(async () => {
    await deleteEveryone();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it.each(Object.entries(PERSONAL))("/%s", async (page, opens) => {
    const file = `${page}/page`;
    const search = typeof opens === "string" ? {} : opens;
    // First as Anna: a page that's empty for everyone would prove nothing.
    const hers = leaks(anna, await open(file, search, anna.signedIn));
    if (typeof opens === "string") expect(hers).toEqual([]);
    else expect(hers).not.toEqual([]);

    expect(leaks(anna, await open(file, search, await stranger()))).toEqual([]);
    expect(leaks(anna, await open(file, search, null))).toEqual([]);
  });

  it("around every page", async () => {
    expect(leaks(anna, await open("app/layout", {}, anna.signedIn))).not.toEqual([]);
    expect(leaks(anna, await open("app/layout", {}, await stranger()))).toEqual([]);
    expect(await open("app/layout", {}, null)).toMatch(/NEXT_REDIRECT.*signin/);
  });

  it.each(pages.filter((page) => page.startsWith("admin")))("/%s is for staff", async (page) => {
    expect(await open(`${page}/page`, {}, await stranger())).toMatch(/^NEXT_.*404/);
    expect(await open(`${page}/page`, {}, null)).toMatch(/^NEXT_.*(404|signin)/);
  });

  it.each(pages.filter((page) => !signedInOnly(page) && !page.startsWith("admin")))(
    "/%s is for everyone",
    async (page) => {
      expect(leaks(anna, await open(`${page}/page`, {}, null))).toEqual([]);
      expect(leaks(anna, await open(`${page}/page`, {}, await stranger()))).toEqual([]);
    }
  );
});
