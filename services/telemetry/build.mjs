import { build } from "esbuild";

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
  // Some libraries still call require(), which an ES module doesn't have.
  banner: {
    js: 'import { createRequire as makeRequire } from "node:module"; const require = makeRequire(import.meta.url);',
  },
});
