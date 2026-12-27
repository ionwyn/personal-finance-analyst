import { randomBytes, verify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getPushKeys, isPushServer, sendPush } from "./push";
import { SoftwareBrowser } from "./software-browser";

const message = { title: "Bistro may have charged you twice", body: "$64.20", path: "/app/plan" };
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("PUSH_PRIVATE_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("APP_URL", "https://finance.example.test");
  vi.stubGlobal("fetch", fetchMock.mockReset().mockResolvedValue(new Response(null)));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("isPushServer", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://jmt17.google.com/fcm/send/abc",
    "https://web.push.apple.com/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("knows %s", (address) => expect(isPushServer(address)).toBe(true));

  it.each([
    "http://web.push.apple.com/abc",
    "https://web.push.apple.com:8443/abc",
    "https://someone@web.push.apple.com/abc",
    "https://web.push.apple.com.evil.example/abc",
    "https://evilpush.apple.com/abc",
    "https://www.google.com/url?q=https://evil.example",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/api/jobs/plaid-sync",
    "not an address",
  ])("refuses %s", (address) => expect(isPushServer(address)).toBe(false));
});

describe("getPushKeys", () => {
  it("is off without a key, or with something that isn't one", () => {
    expect(getPushKeys()?.publicKey).toHaveLength(87);
    vi.stubEnv("PUSH_PRIVATE_KEY", "");
    expect(getPushKeys()).toBeNull();
    vi.stubEnv("PUSH_PRIVATE_KEY", "too short");
    expect(getPushKeys()).toBeNull();
  });
});

describe("sendPush", () => {
  it("sends something only that browser can read", async () => {
    const browser = new SoftwareBrowser();
    expect(await sendPush(browser.address, message, { urgent: false })).toBe("sent");

    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe(browser.address.endpoint);
    expect(Buffer.from(request.body).toString("latin1")).not.toContain("Bistro");
    expect(browser.read(request.body)).toEqual({
      title: message.title,
      body: message.body,
      url: "/signin?next=%2Fapp%2Fplan",
    });
    expect(() => new SoftwareBrowser().read(request.body)).toThrow();
  });

  it("proves which app it's from, and gives no email address", async () => {
    await sendPush(new SoftwareBrowser().address, message, { urgent: true });
    const headers = new Headers(fetchMock.mock.calls[0][1].headers);
    const [, token, key] = headers.get("authorization")!.match(/^vapid t=(.+), k=(.+)$/)!;
    expect(key).toBe(getPushKeys()!.publicKey);

    const [head, claims, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({
      aud: "https://web.push.apple.com",
      sub: "https://finance.example.test",
    });
    const point = Buffer.from(key, "base64url");
    const [x, y] = [point.subarray(1, 33), point.subarray(33)].map((n) => n.toString("base64url"));
    const signed = verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      { key: { kty: "EC", crv: "P-256", x, y }, format: "jwk", dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url")
    );
    expect(signed).toBe(true);
    expect(headers.get("urgency")).toBe("high");
  });

  it("tells a browser that's gone from one that can't be reached just now", async () => {
    const send = () => sendPush(new SoftwareBrowser().address, message, { urgent: false });
    for (const status of [404, 410]) {
      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      expect(await send()).toBe("gone");
    }
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    expect(await send()).toBe("failed");
    fetchMock.mockRejectedValueOnce(new Error("no connection"));
    expect(await send()).toBe("failed");
  });

  it("asks nobody but the browser makers, whatever is in the database", async () => {
    const { address } = new SoftwareBrowser();
    const elsewhere = { ...address, endpoint: "https://internal.example/" };
    expect(await sendPush(elsewhere, message, { urgent: false })).toBe("failed");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
