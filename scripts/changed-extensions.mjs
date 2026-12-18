import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DISPLAY_ONLY = new Set(["displayName", "description", "categories", "keywords"]);
const METADATA_FILES = new Set(["README.md", "CHANGELOG.md"]);
const ROOT_TOOLING_FILES = new Set(["package.json", "bun.lock", "tsconfig.json"]);

function stableJson(value) {
  if (Array.isArray(value)) {
    return (
      "[" + value.map((item) => (item === undefined ? "null" : stableJson(item))).join(",") + "]"
    );
  }
  if (value && typeof value === "object") {
    return (
      "{" +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .toSorted(([a], [b]) => {
          if (a < b) return -1;
          if (a > b) return 1;
          return 0;
        })
        .map(([k, v]) => JSON.stringify(k) + ":" + stableJson(v))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}

function stripDisplay(pkg) {
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) return {};
  const copy = { ...pkg };
  delete copy.contributors;
  if (copy.termo && typeof copy.termo === "object" && !Array.isArray(copy.termo)) {
    const termo = { ...copy.termo };
    for (const key of DISPLAY_ONLY) delete termo[key];
    copy.termo = termo;
  }
  return copy;
}

function normalizeExtRelPath(raw) {
  const unix = String(raw).replaceAll("\\", "/");
  if (unix.split("/").includes("..")) return undefined;
  const stripped = unix.replace(/^extensions\/[^/]+\//, "");
  const normalized = posix.normalize(stripped).replace(/^(?:\.\/)+/, "");
  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    return undefined;
  }
  return normalized;
}

export function classifyChanges(changedPaths, beforePkg, afterPkg) {
  if (!changedPaths.length) return "runtime";
  for (const raw of changedPaths) {
    const rel = normalizeExtRelPath(raw);
    if (!rel) return "runtime";
    if (METADATA_FILES.has(rel) || rel.startsWith("metadata/")) continue;
    if (rel === "package.json" && beforePkg && afterPkg) {
      if (stableJson(stripDisplay(beforePkg)) === stableJson(stripDisplay(afterPkg))) continue;
    }
    return "runtime";
  }
  return "metadata";
}

function readGitJson(ref, filePath, cwd) {
  if (!ref || /^0+$/.test(ref)) return undefined;
  try {
    return JSON.parse(
      execFileSync("git", ["show", ref + ":" + filePath], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    return undefined;
  }
}

export function computeChangedPlan({ baseRef, cwd = process.cwd() } = {}) {
  const changes =
    baseRef && !/^0+$/.test(baseRef)
      ? execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", baseRef, "HEAD", "--"], {
          cwd,
          encoding: "utf8",
        })
          .split("\0")
          .filter(Boolean)
      : [];

  const sharedTooling =
    !changes.length ||
    changes.some((raw) => {
      const file = raw.replaceAll("\\", "/");
      return (
        file.split("/").includes("..") ||
        file.startsWith("scripts/") ||
        file.startsWith(".github/workflows/") ||
        file.startsWith("templates/") ||
        ROOT_TOOLING_FILES.has(file)
      );
    });

  const onDisk = readdirSync(cwd + "/extensions", { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();

  const matrix = [];
  for (const id of onDisk) {
    const extChanges = changes.filter((file) => file.startsWith("extensions/" + id + "/"));
    if (!sharedTooling && !extChanges.length) continue;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(`Invalid extension folder ${id}`);
    const pkgPath = `extensions/${id}/package.json`;
    const afterPkg = JSON.parse(readFileSync(cwd + "/" + pkgPath, "utf8"));
    if (afterPkg.termo?.id !== id) throw new Error(`Expected termo.id to match directory ${id}`);
    if (afterPkg.termo.api !== 1) throw new Error(`Expected API 1 in ${id}`);

    const beforePkg = readGitJson(baseRef, pkgPath, cwd);
    let scope = "runtime";
    if (!beforePkg) scope = "new";
    else if (!sharedTooling) scope = classifyChanges(extChanges, beforePkg, afterPkg);
    const platforms = afterPkg.termo.platforms;
    const macOnly = Array.isArray(platforms) && platforms.length === 1 && platforms[0] === "darwin";
    const runner = scope !== "metadata" && macOnly ? "macos-latest" : "ubuntu-latest";
    matrix.push({ id, scope, runner });
  }

  return {
    sharedTooling,
    matrix,
    runtimeMatrix: matrix.filter((item) => item.scope !== "metadata"),
    metadataOnly: matrix.filter((item) => item.scope === "metadata").map((item) => item.id),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const plan = computeChangedPlan({ baseRef: process.argv[2] });
  console.log(JSON.stringify(plan));
}
