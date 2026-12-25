import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { FEATURES, FORMS, WIDGETS } from "@/lib/telemetry/contract/registry";

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => readFileSync(join("src", file), "utf8"));

/** Every quoted word inside an attribute, whether it's `a="x"` or `a={open ? "x" : "y"}`. */
function labels(attribute: string) {
  const found = new Set<string>();
  for (const source of sources) {
    for (const [, plain, code] of source.matchAll(
      new RegExp(`\\b${attribute}=(?:"([^"]+)"|\\{([^}]*)\\})`, "g")
    )) {
      if (plain) found.add(plain);
      for (const [, id] of (code ?? "").matchAll(/"([^"]+)"/g)) found.add(id);
    }
  }
  return [...found].sort();
}

// A label that isn't registered is silently ignored by the tracker, and a registered
// one that nothing uses would look like a feature nobody touches.
describe("labels in the interface", () => {
  it("match the registered features", () => {
    expect(labels("data-track")).toEqual(Object.keys(FEATURES).sort());
  });

  it("match the registered panels", () => {
    const used = [...labels("data-widget"), ...labels("widget")];
    expect([...new Set(used)].sort()).toEqual(Object.keys(WIDGETS).sort());
  });

  it("match the registered forms, each of which reports being saved", () => {
    expect(labels("data-form")).toEqual(Object.keys(FORMS).sort());
    for (const form of Object.keys(FORMS)) {
      expect(sources.some((source) => source.includes(`formSubmitted("${form}")`))).toBe(true);
    }
  });
});
