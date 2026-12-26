import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"));

await build({
  entryPoints: {
    gateway: "src/gateway/index.ts",
    sink: "src/sink/index.ts",
    setup: "src/setup.ts",
  },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  tsconfig: "tsconfig.json",
  sourcemap: "linked",
  // Libraries stay in node_modules, since some load files from their own folder. zod is
  // bundled, because the contract outside this package couldn't find it otherwise.
  external: Object.keys(dependencies).filter((name) => name !== "zod"),
});
