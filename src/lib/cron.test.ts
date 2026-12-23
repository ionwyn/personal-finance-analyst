import { describe, expect, it } from "vitest";

import { isCronAuthorized } from "@/lib/cron";

const secret = "s3cret-value";

describe("isCronAuthorized", () => {
  it("accepts either header form", () => {
    expect(isCronAuthorized(new Headers({ authorization: `Bearer ${secret}` }), secret)).toBe(true);
    expect(isCronAuthorized(new Headers({ "x-cron-secret": secret }), secret)).toBe(true);
  });

  it("rejects wrong, partial, missing and unconfigured secrets", () => {
    expect(isCronAuthorized(new Headers({ "x-cron-secret": "s3cret" }), secret)).toBe(false);
    expect(isCronAuthorized(new Headers(), secret)).toBe(false);
    expect(isCronAuthorized(new Headers({ authorization: "Bearer " }), "")).toBe(false);
    expect(isCronAuthorized(new Headers({ authorization: "Bearer undefined" }), undefined)).toBe(
      false
    );
  });
});
