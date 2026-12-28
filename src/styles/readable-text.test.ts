import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { tint } from "@/components/shared/tint";

const SRC = join(__dirname, "..");
const MIN_CONTRAST = 4.5; // WCAG AA for small text
const MIN_SIZE = 12;

const SURFACES = ["bg", "surface", "surface-2", "surface-3", "hover"];
const TEXT = ["text", "text-2", "text-3", "accent-text", "pos", "neg", "info", "warn", "invest"];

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

  it.each([
    ["dark", colours(darkTokens)],
    ["light", colours(lightTokens)],
  ])("letters and pictures stand out on their tinted tiles in the %s theme", (_, theme) => {
    // The same mix as `tint()` makes in the browser.
    const mix = (a: string, b: string, share: number) =>
      `#${[1, 3, 5]
        .map((start) => {
          const [x, y] = [a, b].map((colour) => parseInt(colour.slice(start, start + 2), 16));
          return Math.round(x * share + y * (1 - share))
            .toString(16)
            .padStart(2, "0");
        })
        .join("")}`;
    expect(tint("COLOUR")).toEqual({
      background: "color-mix(in srgb, COLOUR 20%, var(--surface))",
      color: "color-mix(in srgb, COLOUR 55%, var(--text))",
    });
    const faint = Object.keys(theme)
      .filter((name) => name.startsWith("cat-"))
      .filter(
        (name) =>
          contrast(mix(theme[name], theme.text, 0.55), mix(theme[name], theme.surface, 0.2)) <
          MIN_CONTRAST
      );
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
