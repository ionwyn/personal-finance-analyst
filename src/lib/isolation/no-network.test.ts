import { connect as connectTls } from "node:tls";
import axios from "axios";
import { expect, it } from "vitest";

import { getPlaidClient } from "@/lib/plaid/client";

const BLOCKED = /Tests can't connect to/;

it("keeps tests away from the internet, however they try", async () => {
  await expect(axios.get("https://example.com")).rejects.toThrow(BLOCKED);
  await expect(axios.get("http://example.com")).rejects.toThrow(BLOCKED);
  const socket = connectTls({ host: "example.com", port: 443 });
  await expect(new Promise((_, reject) => socket.on("error", reject))).rejects.toThrow(BLOCKED);
  const viaFetch = await fetch("https://example.com").catch((error: Error) => error.cause);
  expect(String(viaFetch)).toMatch(BLOCKED);
});

it("hides the real settings from them", () => {
  expect(() => getPlaidClient()).toThrow("PLAID_CLIENT_ID");
  expect(process.env.TOKEN_ENCRYPTION_KEY).toBeUndefined();
  expect(process.env.DATABASE_URL).toMatch(/localhost/);
});
