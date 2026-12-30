import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("downloads the list of companies once for a page full of symbols, and again after a failure", async () => {
  vi.stubEnv("EDGAR_USER_AGENT", "Test test@example.com");
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response("busy", { status: 503 }))
    .mockImplementation(async () =>
      Response.json({
        0: { cik_str: 1, ticker: "AAA", title: "Company A" },
        1: { cik_str: 2, ticker: "BBB", title: "Company B" },
      })
    );
  vi.stubGlobal("fetch", fetchMock);
  const { lookupCik } = await import("./edgar");

  await expect(lookupCik("AAA")).rejects.toThrow("503");
  expect(await Promise.all(["AAA", "bbb", "CCC"].map(lookupCik))).toEqual([
    { cik: 1, title: "Company A" },
    { cik: 2, title: "Company B" },
    null,
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
