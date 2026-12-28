/**
 * Draws every icon of the app from the logo's own numbers: `npx tsx scripts/make-icons.ts`.
 * Run it after changing `components/shared/logo.tsx`, then raise `CACHE_NAME` in `public/sw.js`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { LOGO_BARS, LOGO_BASE, LOGO_STROKE } from "../src/components/shared/logo";

const ROOT = join(import.meta.dirname, "..");
const AMBER = "#f5a524";
const INK = "#1d1400"; // --on-brand
const CREAM = "#fff6e3"; // today's bar, on amber

function bars(colour: (isToday: boolean) => string) {
  return LOGO_BARS.map(
    ([x, top], index) =>
      `<path d="M${x} ${LOGO_BASE}V${top}" stroke="${colour(index === LOGO_BARS.length - 1)}"/>`
  ).join("");
}

/** The logo in the middle of a square, `share` of it wide. The bars don't fill their own 48px. */
function square(share: number, colour: (isToday: boolean) => string, tile = "") {
  const size = 48 / share;
  const offset = (size - 48) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" fill="none" stroke-width="${LOGO_STROKE}" stroke-linecap="round">${tile.replaceAll("SIZE", String(size)).replaceAll("CORNER", String(size * 0.225))}<g transform="translate(${offset} ${offset})">${bars(colour)}</g></svg>`;
}

const onAmber = (isToday: boolean) => (isToday ? CREAM : INK);
const roundTile = `<rect width="SIZE" height="SIZE" rx="CORNER" fill="${AMBER}"/>`;
const fullTile = `<rect width="SIZE" height="SIZE" fill="${AMBER}"/>`;

/**
 * A browser tab shows 16 pixels, so these bars sit exactly on them: 2 wide and 1 apart at 16,
 * and twice that at 32. The heights are the logo's.
 */
function tab(ink: string, extra = "") {
  const tops = [10, 20, 14, 20, 4];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${extra}${tops
    .map(
      (top, index) =>
        `<rect x="${2 + index * 6}" y="${top}" width="4" height="${28 - top}" rx="1" ${
          index === tops.length - 1 ? `fill="${AMBER}"` : `class="ink" fill="${ink}"`
        }/>`
    )
    .join("")}</svg>`;
}

/** An .ico file is a short list of where each picture starts, then the pictures. */
function ico(pictures: { size: number; png: Buffer }[]) {
  const header = Buffer.alloc(6 + pictures.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let start = header.length;
  pictures.forEach(({ size, png }, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(start, at + 12);
    start += png.length;
  });
  return Buffer.concat([header, ...pictures.map((picture) => picture.png)]);
}

async function main() {
  const { default: sharp } = await import("sharp");
  const png = (svg: string, size: number) =>
    sharp(Buffer.from(svg), { density: 72 * Math.max(1, size / 24) })
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toBuffer();
  const save = (file: string, data: Buffer | string) => writeFileSync(join(ROOT, file), data);

  const app = square(0.76, onAmber, roundTile);
  // Phones cut their own shape out of these two, so the amber runs to the edge.
  const cut = square(0.64, onAmber, fullTile);
  const whole = square(0.76, onAmber, fullTile);
  // Android colours this one itself and only looks at its shape.
  const badge = square(0.94, () => "#ffffff");

  for (const size of [192, 512]) {
    save(`public/icons/wyn-icon-${size}.png`, await png(app, size));
    save(`public/icons/wyn-maskable-${size}.png`, await png(cut, size));
  }
  const apple = await png(whole, 180);
  save("src/app/apple-icon.png", apple);
  // Its old address, for anything that still asks there.
  save("public/icons/wyn-apple-touch-icon.png", apple);
  save("public/icons/wyn-notification-badge.png", await png(badge, 96));

  // The tab icon follows the browser's light or dark tabs. The .ico can't, so its grey suits both.
  const dark = "<style>@media (prefers-color-scheme:dark){.ink{fill:#f3f0ea}}</style>";
  save("src/app/icon.svg", tab("#1d1b17", dark));
  save(
    "src/app/favicon.ico",
    ico(
      await Promise.all(
        [16, 32].map(async (size) => ({ size, png: await png(tab("#8a847a"), size) }))
      )
    )
  );
}

void main();
