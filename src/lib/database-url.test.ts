import { describe, expect, it } from "vitest";

import { checkedConnection } from "./database-url";

const URL = "postgresql://me:pass@db.example.test/app";

describe("checkedConnection", () => {
  it("asks for the full check wherever encryption is asked for", () => {
    expect(checkedConnection(`${URL}?sslmode=require`)).toBe(`${URL}?sslmode=verify-full`);
    expect(checkedConnection(`${URL}?a=1&sslmode=prefer&b=2`)).toBe(
      `${URL}?a=1&sslmode=verify-full&b=2`
    );
  });

  it("leaves everything else as it is", () => {
    for (const url of [
      URL,
      `${URL}?sslmode=disable`,
      `${URL}?sslmode=no-verify`,
      `${URL}?uselibpqcompat=true&sslmode=require`,
    ]) {
      expect(checkedConnection(url)).toBe(url);
    }
    expect(checkedConnection(undefined)).toBeUndefined();
  });
});
