import { expect, it } from "vitest";

import { describeDevice } from "./device";

const APPLE = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const CHROMIUM = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0";

it.each([
  [
    `(iPhone; CPU iPhone OS 18_7 like Mac OS X) ${APPLE} Version/26.6 Safari/604.1`,
    "Safari on iPhone",
  ],
  [
    `(iPhone; CPU iPhone OS 18_7 like Mac OS X) ${APPLE} CriOS/158.0 Safari/604.1`,
    "Chrome on iPhone",
  ],
  [`(Macintosh; Intel Mac OS X 10_15_7) ${CHROMIUM} Safari/537.36`, "Chrome on Mac"],
  [`(Windows NT 10.0; Win64; x64) ${CHROMIUM} Safari/537.36 Edg/158.0`, "Edge on Windows"],
  [`(Linux; Android 10; K) ${CHROMIUM} Mobile Safari/537.36`, "Chrome on Android"],
  ["curl/8.7.1", "Unknown device"],
  [null, "Unknown device"],
])("names the browser and device in %s", (userAgent, name) => {
  expect(describeDevice(userAgent)).toBe(name);
});
