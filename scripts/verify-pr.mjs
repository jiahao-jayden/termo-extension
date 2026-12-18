import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const FORBIDDEN_TERMO_FIELDS = [
  "official",
  "verified",
  "featured",
  "releaseVersion",
  "publisher",
  "owner",
  "maintainers",
  "installCount",
];

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
function findSymlinks(rootDir) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = join(dir, entry.name);
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) {
        found.push(full);
      } else if (stat.isDirectory()) {
        walk(full);
      }
    }
  };
  walk(rootDir);
  return found;
}

export function authors(pkg) {
  const { author, contributors = [] } = pkg;
  if (!Array.isArray(contributors)) throw new Error("contributors 必须为数组");
  const logins = [author, ...contributors];
  if (logins.some((login) => typeof login !== "string" || !LOGIN_PATTERN.test(login)))
    throw new Error("author 和 contributors 必须使用 GitHub 用户名");
  if (new Set(logins.map((login) => login.toLowerCase())).size !== logins.length)
    throw new Error("作者和贡献者不能重复");
  return logins;
}

export function verifySources({ cwd = process.cwd(), baseRef, actor, owner, approved = false }) {
  const root = join(cwd, "extensions");
  if (!lstatSync(root).isDirectory()) throw new Error("extensions 必须为普通目录");
  const base = new Map();
  if (baseRef && !/^0+$/.test(baseRef)) {
    if (!/^(HEAD|[a-f0-9]{40})$/.test(baseRef)) throw new Error("无效的基准提交");
    const paths = execFileSync(
      "git",
      ["ls-tree", "--name-only", "-r", "-z", baseRef, "extensions"],
      { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
    );
    for (const file of paths.split("\0")) {
      if (/^extensions\/[^/]+\/package\.json$/.test(file)) base.set(file.split("/")[1], file);
    }
  }
  const lines = ["# Generated from extensions/*/package.json by scripts/verify-pr.mjs."];
  const trusted = approved || (owner && actor?.toLowerCase() === owner.toLowerCase());
  const dirs = readdirSync(root, { withFileTypes: true }).toSorted((a, b) =>
    a.name.localeCompare(b.name, "en"),
  );
  for (const dir of dirs) {
    if (dir.isSymbolicLink()) throw new Error("禁止扩展目录符号链接");
    if (!dir.isDirectory()) continue;
    const id = dir.name;
    const path = join(root, id);
    if (!ID_PATTERN.test(id) || findSymlinks(path).length)
      throw new Error("非法扩展目录或符号链接 " + id);
    const pkg = JSON.parse(readFileSync(join(path, "package.json"), "utf8"));
    if (pkg.termo?.id !== id || pkg.termo.api !== 1) throw new Error("扩展 ID 或 API 无效 " + id);
    for (const field of [...FORBIDDEN_TERMO_FIELDS, "runner", "status"]) {
      if (Object.hasOwn(pkg.termo, field) || Object.hasOwn(pkg, field))
        throw new Error(id + " 禁止自声明 " + field);
    }
    const logins = authors(pkg);
    const previous = base.get(id);
    if (actor && !trusted) {
      const original = previous
        ? JSON.parse(
            execFileSync("git", ["show", baseRef + ":" + previous], { cwd, encoding: "utf8" }),
          ).author
        : actor;
      if (original?.toLowerCase() !== pkg.author.toLowerCase())
        throw new Error(id + " 作者变更须由仓库所有者审核");
    }
    base.delete(id);
    lines.push("/extensions/" + id + "/ " + logins.map((login) => "@" + login).join(" "));
  }
  if (actor && !trusted && base.size) throw new Error("移除扩展须由仓库所有者审核");
  return lines.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const owners = verifySources({
    baseRef: process.argv[2],
    actor: process.env.PR_AUTHOR,
    owner: process.env.REPO_OWNER,
    approved: Boolean(
      process.env.REPO_OWNER &&
      process.env.APPROVING_REVIEWERS?.split(",").some(
        (login) => login.toLowerCase() === process.env.REPO_OWNER.toLowerCase(),
      ),
    ),
  });
  if (process.argv.includes("--write")) writeFileSync(".github/CODEOWNERS", owners);
}
