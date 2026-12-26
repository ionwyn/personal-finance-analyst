import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@contract": here("../../src/lib/telemetry/contract"),
      // The contract sits outside this package, so it needs telling which zod to use.
      zod: here("./node_modules/zod"),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
