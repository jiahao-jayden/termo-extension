import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import manifest from "../package.json" with { type: "json" };

const root = resolve(import.meta.dirname, "..");
const outdir = resolve(process.argv[2] ?? join(root, "dist"));
const { name, version, termo } = manifest;
const options = {
  absWorkingDir: root,
  outdir,
  outbase: join(root, "src"),
  bundle: true,
  external: ["@termo/extension/*", "react", "react/*"],
  minify: true,
  format: "esm" as const,
};
await mkdir(outdir, { recursive: true });
await Promise.all([
  build({ ...options, entryPoints: [termo.backend], platform: "node", target: "node24" }),
  build({
    ...options,
    entryPoints: termo.pages.map((page) => page.entry),
    platform: "browser",
    loader: { ".css": "text" },
    target: "chrome156",
    jsx: "automatic",
  }),
]);
const entry = (path: string) => path.slice("src/".length).replace(/\.tsx?$/, ".js");
await writeFile(
  join(outdir, "package.json"),
  JSON.stringify(
    {
      name,
      version,
      private: true,
      type: "module",
      termo: {
        ...termo,
        backend: entry(termo.backend),
        pages: termo.pages.map((page) => ({ ...page, entry: entry(page.entry) })),
      },
    },
    null,
    2,
  ) + "\n",
);
