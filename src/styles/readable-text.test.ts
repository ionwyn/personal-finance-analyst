import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LOGO_PALETTE, textOn } from "@/lib/investments/shared/logo";

const SRC = join(__dirname, "..");
const MIN_CONTRAST = 4.5; // WCAG AA for small text
const MIN_SIZE = 12;

const SURFACES = ["bg", "surface", "surface-2", "surface-3", "hover"];
const TEXT = [
  "text",
  "text-2",
  "text-3",
  "text-4",
  "accent-text",
  "pos",
  "neg",
  "info",
  "warn",
  "invest",
];

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const [darkTokens, lightTokens] = readFileSync(join(__dirname, "_tokens.scss"), "utf8").split(
  '[data-theme="light"] {'
);
const colours = (source: string) =>
  Object.fromEntries(
    [...source.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]])
  );

describe("readable text", () => {
  it.each([
    ["dark", colours(darkTokens)],
    ["light", colours(lightTokens)],
  ])("text colours stand out on every surface in the %s theme", (_, theme) => {
    const faint = TEXT.flatMap((text) =>
      SURFACES.filter((surface) => contrast(theme[text], theme[surface]) < MIN_CONTRAST).map(
        (surface) => `--${text} on --${surface}`
      )
    );
    expect(faint).toEqual([]);
  });

  it("letters stand out on every logo colour", () => {
    const faint = LOGO_PALETTE.filter((colour) => contrast(textOn(colour), colour) < MIN_CONTRAST);
    expect(faint).toEqual([]);
  });

  it(`no text is smaller than ${MIN_SIZE}px`, () => {
    const small = globSync("**/*.{scss,css,tsx}", { cwd: SRC }).flatMap((file) =>
      [
        ...readFileSync(join(SRC, file), "utf8").matchAll(
          /(?:font-size: |fontSize: |fontSize=\{)([\d.]+)(?=px|[,\s}])/g
        ),
      ]
        .filter((match) => Number(match[1]) < MIN_SIZE && !/^0?\./.test(match[1]))
        .map((match) => `${file}: ${match[0]}`)
    );
    expect(small).toEqual([]);
  });
});
