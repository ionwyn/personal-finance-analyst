import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/jobs/demo-seed/route";
import { seedMockupDemo } from "@/lib/seed/mockup";

vi.mock("@/lib/seed/mockup", () => ({ seedMockupDemo: vi.fn() }));

const call = (secret?: string) =>
  GET(
    new Request("http://localhost/api/jobs/demo-seed", {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    })
  );

describe("daily demo seed", () => {
  beforeEach(() => {
    vi.stubEnv("DEPLOYMENT_MODE", "demo");
    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.mocked(seedMockupDemo).mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("seeds when the demo's cron calls", async () => {
    expect((await call("s3cret")).status).toBe(200);
    expect(seedMockupDemo).toHaveBeenCalledOnce();
  });

  it("refuses a caller without the secret", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("wrong")).status).toBe(401);
    expect(seedMockupDemo).not.toHaveBeenCalled();
  });

  it.each(["private", "", "Demo"])("does nothing when the deployment is %j", async (mode) => {
    vi.stubEnv("DEPLOYMENT_MODE", mode);
    expect((await call("s3cret")).status).toBe(200);
    expect(seedMockupDemo).not.toHaveBeenCalled();
  });
});
