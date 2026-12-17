import manifest from "../package.json" with { type: "json" };
import { resolve } from "node:path";

const { termo } = manifest;
const backend = resolve(termo.backend);
async function bundle(entry, target, out) {
  await Bun.build({
    entrypoints: [entry],
    target,
    format: "esm",
    external: ["react", "react/*", "@termo/extension/*"],
    outdir: "dist",
    naming: out,
    plugins: target === "node" && entry !== termo.backend ? [{
      name: "shared-backend",
      setup(builder) {
        builder.onResolve({filter: /backend$/}, ({ path, resolveDir }) => {
          if (resolve(resolveDir, path + ".ts") === backend) return { path: "../backend/index.mjs", external: true };
        });
      },
    }] : [],
  });
  return out;
}

for (const group of ["pages", "editors", "panels"]) {
  for (const item of termo[group] ?? []) {
    if (item.entry) item.entry = await bundle(item.entry, group === "panels" ? "node" : "browser", group + "/" + item.id + ".mjs");
  }
}
termo.backend = await bundle(termo.backend, "node", "backend/index.mjs");
await Bun.write("dist/package.json", JSON.stringify({ name: manifest.name, private: true, type: "module", termo }, null, 2));
