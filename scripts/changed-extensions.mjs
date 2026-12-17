import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const base = process.argv[2];
const changes =
  base && !/^0+$/.test(base)
    ? execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", base, "HEAD", "--"], {
        encoding: "utf8",
      })
        .split("\0")
        .filter(Boolean)
    : [];
const all = !changes.length || changes.some((path) => !path.startsWith("extensions/"));
const ids = readdirSync("extensions", { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((id) => all || changes.some((path) => path.startsWith(`extensions/${id}/`)))
  .toSorted();

for (const id of ids) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`Invalid extension folder ${id}`);
  const { termo } = JSON.parse(readFileSync(`extensions/${id}/package.json`, "utf8"));
  if (termo?.id !== id) throw new Error(`Expected termo.id to match directory ${id}`);
  if (termo.api !== 1) throw new Error(`Expected API 1 in ${id}`);
}
console.log(JSON.stringify(ids));
