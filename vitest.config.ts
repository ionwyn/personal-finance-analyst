import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["./vitest.setup.ts"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // For tests that use the simulator in services/telemetry.
      "@contract": fileURLToPath(new URL("./src/lib/telemetry/contract", import.meta.url)),
    },
  },
});
