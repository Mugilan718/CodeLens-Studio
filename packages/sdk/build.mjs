import { build } from "esbuild";
import { writeFileSync } from "node:fs";
await build({
  entryPoints: ["packages/sdk/express.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: "dist/express.mjs",
});
const runtime = await build({
  entryPoints: ["packages/sdk/auto.ts"],
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
});
await build({
  entryPoints: ["packages/sdk/vite.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "dist/vite.mjs",
  define: { __LENS_RUNTIME__: JSON.stringify(runtime.outputFiles[0].text) },
});
writeFileSync(
  "dist/vite.d.mts",
  "export declare function codeLens(options?: { configFile?: string; endpoints?: string[] }): import('vite').Plugin;\n",
);
