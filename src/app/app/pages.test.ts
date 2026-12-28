import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const APP = __dirname;
const sections = readdirSync(APP, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const pages = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter((path) =>
  path.endsWith("page.tsx")
);

describe("pages of the app", () => {
  it.each(sections)("%s has its own loading placeholder", (section) => {
    // Without one, Next.js shows the dashboard's while the page loads.
    expect(existsSync(join(APP, section, "loading.tsx"))).toBe(true);
  });

  it.each(pages)("%s names its browser tab", (page) => {
    expect(readFileSync(join(APP, page), "utf8")).toMatch(
      /export (const metadata\b|(async )?function generateMetadata\b)/
    );
  });
});
