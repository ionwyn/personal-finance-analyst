import axios, { type AxiosAdapter, AxiosError } from "axios";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";

import { getPlaidErrorCode } from "@/lib/plaid/errors";
import { stripRequestFromErrors, withSafeErrors } from "@/lib/safe-provider-error";

const failing: AxiosAdapter = async (config) => {
  throw new AxiosError("Request failed with status code 400", "ERR_BAD_REQUEST", config, null, {
    status: 400,
    statusText: "Bad Request",
    headers: {},
    config,
    data: { error_code: "ITEM_LOGIN_REQUIRED", request_id: "req_1" },
  });
};

describe("provider errors", () => {
  it("keeps the error code and drops the keys and token that were sent", async () => {
    const client = stripRequestFromErrors(axios.create({ adapter: failing }));

    const error = await client
      .post("/x", { access_token: "token-value" }, { headers: { "PLAID-SECRET": "key-value" } })
      .catch((caught: unknown) => caught);

    expect(getPlaidErrorCode(error)).toBe("ITEM_LOGIN_REQUIRED");
    const printed = inspect(error, { depth: 10 });
    expect(printed).not.toContain("token-value");
    expect(printed).not.toContain("key-value");
  });

  it("cuts the query from an address that an SDK error keeps", async () => {
    const client = withSafeErrors({
      accounts: {
        list: async () => {
          throw Object.assign(new Error("failed"), { url: "https://x.test/a?userSecret=s3cret" });
        },
      },
    });

    const error = await client.accounts.list().catch((caught: unknown) => caught);

    expect(inspect(error)).not.toContain("s3cret");
  });
});
