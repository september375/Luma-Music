import { build } from "esbuild";
import { mkdirSync, copyFileSync } from "node:fs";
mkdirSync("dist", { recursive: true });
for (const file of ["index.html", "style.css", "logo.svg"])
  copyFileSync("ui/" + file, "dist/" + file);
await build({
  entryPoints: ["ui/main.js"],
  bundle: true,
  format: "esm",
  target: "es2021",
  minify: true,
  outdir: "dist",
  splitting: true,
});

