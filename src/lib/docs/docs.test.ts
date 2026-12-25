import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { NAV_ENTRIES } from "@/components/layout/nav-items";
import { skipReason, staleGuides } from "@/lib/docs/check";
import { CATEGORIES, getDocs } from "@/lib/docs/content";

const root = process.cwd();
const docs = getDocs();
const routes = new Set(docs.flatMap((doc) => doc.routes));
const slugs = new Set(docs.map((doc) => doc.slug));

/** Every signed-in page, as the URL pattern a guide lists under `routes`. */
function appPages(dir = path.join(root, "src/app/app"), url = "/app"): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return appPages(path.join(dir, entry.name), `${url}/${entry.name}`);
    return entry.name === "page.tsx" ? [url] : [];
  });
}

describe("guides", () => {
  it("cover every page in the app", () => {
    // A new page needs a guide: add its URL to the `routes` of a file in docs/guide.
    expect(appPages().filter((url) => !routes.has(url))).toEqual([]);
  });

  it("cover every menu entry", () => {
    const missing = NAV_ENTRIES.filter(
      (entry) => entry.href.startsWith("/app") && !routes.has(entry.href.split("?")[0])
    );
    expect(missing.map((entry) => entry.href)).toEqual([]);
  });

  it("only name pages and code that exist", () => {
    const pages = new Set(appPages());
    expect([...routes].filter((url) => !pages.has(url))).toEqual([]);
    const covered = docs.flatMap((doc) => doc.covers);
    expect(covered.filter((file) => !existsSync(path.join(root, file)))).toEqual([]);
  });

  it("belong to a known category", () => {
    expect(docs.filter((doc) => !CATEGORIES.includes(doc.category))).toEqual([]);
  });

  it("have no broken links or pictures", () => {
    const broken = docs.flatMap((doc) =>
      [...doc.body.matchAll(/\]\(([^)\s]+)\)/g)]
        .map((match) => match[1])
        .filter((href) => {
          if (/^(https?:|#)/.test(href)) return false;
          if (href.startsWith("/docs/") && path.extname(href)) {
            return !existsSync(path.join(root, "public", href));
          }
          // Other site pages, such as the privacy policy.
          if (href.startsWith("/")) return false;
          return !slugs.has(href.split("#")[0]);
        })
        .map((href) => `${doc.slug}: ${href}`)
    );
    expect(broken).toEqual([]);
  });
});

describe("pull request docs check", () => {
  const guides = [{ slug: "pay-cycles", covers: ["src/lib/cycles/", "src/proxy.ts"] }];

  it("asks for the guide when covered code changes", () => {
    expect(staleGuides(guides, ["src/lib/cycles/reservation.ts"])).toHaveLength(1);
    expect(staleGuides(guides, ["src/proxy.ts"])).toHaveLength(1);
  });

  it("is satisfied by a guide update, unrelated files or tests", () => {
    const code = "src/lib/cycles/reservation.ts";
    expect(staleGuides(guides, [code, "docs/guide/pay-cycles.md"])).toEqual([]);
    expect(staleGuides(guides, ["src/lib/other.ts"])).toEqual([]);
    expect(staleGuides(guides, ["src/lib/cycles/reservation.test.ts"])).toEqual([]);
  });

  it("needs a reason to be skipped", () => {
    expect(skipReason("Docs: not needed, only a rename")).not.toBeNull();
    expect(skipReason("Docs: not needed")).toBeNull();
    expect(skipReason("Docs: not needed —")).toBeNull();
    expect(skipReason("<!--\nDocs: not needed, example\n-->")).toBeNull();
    expect(skipReason("<!--\nDocs: not needed, never closed")).toBeNull();
  });
});
