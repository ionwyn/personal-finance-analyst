import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PAGE_COLOR } from "./page-color";

/** The look is a short list of colours, sizes and corners. This stops a style file from adding to it. */

const SRC = join(__dirname, "..");
const TOKENS = "styles/_tokens.scss";

/** The words above the fold on the public page are the one place with room for more. */
const LANDING = "app/landing.module.css";

const TEXT_SIZES = [12, 13, 14, 16, 26, 28, 40];

const styles = globSync("**/*.{scss,css}", { cwd: SRC });
const code = globSync("**/*.{ts,tsx}", { cwd: SRC }).filter((file) => !file.includes(".test."));

/** Files that can't read the tokens, and why. */
const OWN_COLOURS = new Set([
  "app/global-error.tsx", // shown when even the styles didn't load
  "styles/page-color.ts", // compared with the tokens below
]);

function lines(file: string) {
  return readFileSync(join(SRC, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""))
    .split("\n")
    .map((text, index) => ({ at: `${file}:${index + 1}`, text: text.replace(/\/\/.*$/, "") }));
}

function offenders(files: string[], isWrong: (text: string, file: string) => boolean) {
  return files
    .flatMap((file) =>
      lines(file)
        .filter((line) => isWrong(line.text, file))
        .map((line) => `${line.at} ${line.text.trim()}`)
    )
    .join("\n");
}

describe("the look", () => {
  it("takes every colour from the tokens", () => {
    const isColour = /(?<![\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgb|hsl)a?\(/i;
    const files = [...styles, ...code].filter((file) => file !== TOKENS && !OWN_COLOURS.has(file));
    expect(offenders(files, (text) => isColour.test(text))).toBe("");
  });

  it("only uses tokens that exist", () => {
    const tokens = new Set(
      [...readFileSync(join(SRC, TOKENS), "utf8").matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1])
    );
    const setElsewhere = [...styles, ...code].flatMap((file) =>
      [
        ...readFileSync(join(SRC, file), "utf8").matchAll(
          /(--[\w-]+)"?\]?(?: as string\])?:|variable: "(--[\w-]+)"/g
        ),
      ].map((m) => m[1] ?? m[2])
    );
    const known = new Set([...tokens, ...setElsewhere, "--trigger-width"]);
    const isUnknown = (text: string) =>
      [...text.matchAll(/var\((--[\w-]+)[,)]/g)].some((match) => !known.has(match[1]));
    expect(offenders([...styles, ...code], isUnknown)).toBe("");
  });

  it(`sets text in ${TEXT_SIZES.join(", ")} pixels`, () => {
    const isOther = (text: string) => {
      const size = text.match(/(?:font-size: |fontSize: |fontSize=\{)([\d.]+)(px|[,\s}])/);
      return size ? !TEXT_SIZES.includes(Number(size[1])) : /font-size: clamp/.test(text);
    };
    expect(offenders([...styles, ...code], (text, file) => file !== LANDING && isOther(text))).toBe(
      ""
    );
  });

  it("tells the phone the colours the pages really have", () => {
    const pages = [...readFileSync(join(SRC, TOKENS), "utf8").matchAll(/--bg: (#\w+);/g)];
    expect(pages.map((match) => match[1])).toEqual([PAGE_COLOR.dark, PAGE_COLOR.light]);
  });

  it("has one typeface", () => {
    expect(
      offenders(
        [...styles, ...code],
        (text) => /font-?family:/i.test(text) && !/inherit|var\(--font-sans\)|system-ui/.test(text)
      )
    ).toBe("");
  });

  it("rounds corners in the sizes there are", () => {
    const isOwn = (text: string) => {
      const value =
        text.match(/border-radius: ([^;]+);/)?.[1] ?? text.match(/borderRadius: ([^,}]+)/)?.[1];
      if (!value || /^(inherit|radius)$/.test(value.trim())) return false;
      return !value
        .replace(/"/g, "")
        .trim()
        .split(/\s+/)
        .every((part) => part === "0" || /^var\(--radius(-sm|-lg|-full)?\)$/.test(part));
    };
    expect(
      offenders([...styles, ...code], (text, file) => !OWN_COLOURS.has(file) && isOwn(text))
    ).toBe("");
  });
});
