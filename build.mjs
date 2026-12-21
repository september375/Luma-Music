import { build } from "esbuild";
import { mkdirSync, copyFileSync, readFileSync } from "node:fs";
mkdirSync("dist", { recursive: true });
for (const file of ["index.html", "style.css", "surfaces.css", "logo.svg"])
  copyFileSync("ui/" + file, "dist/" + file);
copyFileSync("assets/manrope.woff2", "dist/manrope.woff2");
await build({
  plugins: [
    {
      name: "font-license",
      setup(b) {
        b.onResolve({ filter: /^luma-font-license$/ }, () => ({
          path: "Manrope-LICENSE",
          namespace: "license",
        }));
        b.onLoad({ filter: /.*/, namespace: "license" }, () => ({
          contents: readFileSync("Manrope-LICENSE", "utf8"),
          loader: "text",
        }));
      },
    },
  ],
  entryPoints: ["ui/main.js"],
  bundle: true,
  format: "esm",
  target: "es2021",
  minify: true,
  outdir: "dist",
  splitting: true,
});
