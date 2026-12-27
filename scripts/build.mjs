import { build } from "esbuild";

// Prevent SDK debugging switches in the host environment from tracing private requests.
const traces = ["GATE", "KUCOIN", "CB", "HTX", "KRAKEN", "BYBIT", "BITGET"];
await build({
  entryPoints: ["src/main.ts"],
  outfile: "main.js",
  external: ["obsidian"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  define: Object.fromEntries(
    traces.map((prefix) => ["process.env." + prefix + "TRACE", "false"]),
  ),
});
