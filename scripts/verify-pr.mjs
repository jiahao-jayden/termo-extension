import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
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
const VALID_RUNNERS = new Set(["ubuntu-latest", "macos-latest", "windows-latest"]);

const norm = (value) => String(value ?? "").trim().toLowerCase();
const own = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

function stableJson(value) {
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : stableJson(item))).join(",") + "]";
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

function hasCaseInsensitiveDuplicates(items) {
  const seen = new Set();
  for (const item of items) {
    const key = norm(item);
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

export function verifyPullRequest({
  baseRegistry,
  headRegistry,
  prAuthor,
  approvingReviewers = [],
  onDiskIds,
  manifestsByDir,
}) {
  const errors = [];
  if (
    !headRegistry ||
    typeof headRegistry !== "object" ||
    headRegistry.schemaVersion !== 1 ||
    !Array.isArray(headRegistry.teamReviewers) ||
    headRegistry.teamReviewers.length === 0 ||
    !headRegistry.extensions ||
    typeof headRegistry.extensions !== "object" ||
    Array.isArray(headRegistry.extensions)
  ) {
    return { ok: false, errors: ["registry/extensions.json 格式无效"] };
  }

  for (const reviewer of headRegistry.teamReviewers) {
    if (typeof reviewer !== "string" || !LOGIN_PATTERN.test(reviewer)) {
      errors.push(`teamReviewers 包含无效的 GitHub 身份：${String(reviewer)}`);
    }
  }
  if (hasCaseInsensitiveDuplicates(headRegistry.teamReviewers)) {
    errors.push("teamReviewers 存在大小写重复的 GitHub 身份");
  }

  const author = norm(prAuthor);
  const team = new Set((baseRegistry.teamReviewers ?? []).map(norm));
  const approvedByTeam = approvingReviewers.some((reviewer) => {
    const login = norm(reviewer);
    return login !== author && team.has(login);
  });
  const authorIsTeam = Boolean(author) && team.has(author);

  if (
    stableJson((baseRegistry.teamReviewers ?? []).map(norm).toSorted()) !==
      stableJson(headRegistry.teamReviewers.map(norm).toSorted()) &&
    !approvedByTeam
  ) {
    errors.push("修改 teamReviewers 需要 Termo 团队审核批准");
  }

  const onDiskSet = new Set(onDiskIds);
  const seenDirsLower = new Set();
  const seenManifestIds = new Map();
  for (const dir of onDiskIds) {
    const dirLower = dir.toLowerCase();
    if (seenDirsLower.has(dirLower)) {
      errors.push(`扩展目录名存在大小写冲突：${dir}`);
    }
    seenDirsLower.add(dirLower);

    const termo = own(manifestsByDir, dir);
    if (!termo || typeof termo !== "object" || Array.isArray(termo)) {
      errors.push(`extensions/${dir}/package.json 缺少有效的 termo 清单`);
      continue;
    }
    for (const field of FORBIDDEN_TERMO_FIELDS) {
      if (Object.hasOwn(termo, field) && termo[field] !== undefined) {
        errors.push(`extensions/${dir}/package.json 禁止自行声明市场托管字段 "${field}"`);
      }
    }
    const manifestId = typeof termo.id === "string" ? termo.id : "";
    const manifestLower = manifestId.toLowerCase();
    if (!ID_PATTERN.test(dir) || manifestId !== dir || seenManifestIds.has(manifestLower)) {
      errors.push(`扩展 ID 重复或与目录名不一致：${dir} -> ${String(termo.id)}`);
    }
    seenManifestIds.set(manifestLower, dir);
  }

  const allIds = new Set([
    ...Object.keys(baseRegistry.extensions ?? {}),
    ...Object.keys(headRegistry.extensions ?? {}),
  ]);

  for (const id of allIds) {
    const base = own(baseRegistry.extensions, id);
    const head = own(headRegistry.extensions, id);

    if (head) {
      if (!ID_PATTERN.test(id) || head.id !== id) {
        errors.push(`registry 条目键 "${id}" 无效或与 id 字段不一致`);
        continue;
      }
      if (typeof head.owner !== "string" || !LOGIN_PATTERN.test(head.owner)) {
        errors.push(`扩展 "${id}" 的 owner 无效：${String(head.owner)}`);
        continue;
      }
      if (
        !Array.isArray(head.maintainers) ||
        head.maintainers.length === 0 ||
        head.maintainers.some((m) => typeof m !== "string" || !LOGIN_PATTERN.test(m))
      ) {
        errors.push(`扩展 "${id}" 的 maintainers 格式无效`);
        continue;
      }
      if (typeof head.official !== "boolean") {
        errors.push(`扩展 "${id}" 的 official 必须为布尔值`);
        continue;
      }
      if (head.status !== "active" && head.status !== "delisted") {
        errors.push(`扩展 "${id}" 的 status 无效：${String(head.status)}`);
        continue;
      }
      if (head.runner !== undefined && !VALID_RUNNERS.has(head.runner)) {
        errors.push(`扩展 "${id}" 的 runner 无效：${String(head.runner)}`);
        continue;
      }
      if (hasCaseInsensitiveDuplicates(head.maintainers)) {
        errors.push(`扩展 "${id}" 的 maintainers 存在大小写重复`);
      }
      if (!head.maintainers.some((m) => norm(m) === norm(head.owner))) {
        errors.push(`扩展 "${id}" 的 maintainers 必须包含 owner (${head.owner})`);
      }
    }

    if (base && !head) {
      errors.push(`扩展 ID "${id}" 不可从 registry 删除；下架请标记 status 为 delisted`);
      continue;
    }

    if (!base && head) {
      if (head.official && !approvedByTeam) {
        errors.push(`扩展 "${id}" 不可自行声明 official: true，需 Termo 团队审核`);
      }
      if (head.status !== "active") {
        errors.push(`新投稿扩展 "${id}" 的初始状态必须为 active`);
      }
      if (author && norm(head.owner) !== author && !approvedByTeam) {
        errors.push(`新投稿扩展 "${id}" 的 owner 须与 PR 作者一致，或经 Termo 团队审核`);
      }
      if (head.runner && head.runner !== "ubuntu-latest" && !approvedByTeam) {
        errors.push(`新投稿扩展 "${id}" 申请 ${head.runner} 运行器需经 Termo 团队审核批准`);
      }
      if (head.status === "active" && !onDiskSet.has(id)) {
        errors.push(`registry 中登记为 active 的扩展 "${id}" 缺少目录 extensions/${id}`);
      }
      continue;
    }

    if (base && head) {
      if (base.status === "delisted") {
        if (head.status !== "delisted" || onDiskSet.has(id)) {
          errors.push(`已下架扩展 ID "${id}" 永久保留，禁止复用或重新上架`);
        } else if (stableJson(base) !== stableJson(head) && !approvedByTeam) {
          errors.push(`已下架扩展 "${id}" 的归属记录禁止未经 Termo 团队审核修改`);
        }
        continue;
      }

      const authorIsOwner = Boolean(author) && norm(base.owner) === author;

      if (head.status !== base.status && !authorIsOwner && !approvedByTeam && !authorIsTeam) {
        errors.push(`只有扩展所有者 (${base.owner}) 或 Termo 团队可以将 "${id}" 下架`);
      }

      if (head.status === "active" && !onDiskSet.has(id)) {
        errors.push(`registry 中状态为 active 的扩展 "${id}" 缺少目录 extensions/${id}`);
      } else if (head.status === "delisted" && onDiskSet.has(id)) {
        errors.push(`已下架扩展 "${id}" 不得继续保留在 extensions/ 目录`);
      }

      if (norm(base.owner) !== norm(head.owner) && !approvedByTeam) {
        errors.push(`扩展 "${id}" 的所有权转移必须经 Termo 团队审核批准`);
      }

      if (base.official !== head.official && !approvedByTeam) {
        errors.push(`变更扩展 "${id}" 的 official 认证状态必须经 Termo 团队审核批准`);
      }

      const baseRunner = base.runner ?? "ubuntu-latest";
      const headRunner = head.runner ?? "ubuntu-latest";
      if (baseRunner !== headRunner && !approvedByTeam) {
        errors.push(`变更扩展 "${id}" 的运行器（${baseRunner} -> ${headRunner}）需经 Termo 团队审核批准`);
      }

      const baseM = stableJson((base.maintainers ?? []).map(norm).toSorted());
      const headM = stableJson((head.maintainers ?? []).map(norm).toSorted());
      if (baseM !== headM && !authorIsOwner && !approvedByTeam && !authorIsTeam) {
        errors.push(`只有扩展所有者或 Termo 团队可以变更 "${id}" 的 maintainers`);
      }
    }
  }

  for (const dir of onDiskIds) {
    if (!own(headRegistry.extensions, dir)) {
      errors.push(`扩展目录 extensions/${dir} 未在 registry/extensions.json 中登记`);
    }
  }

  return { ok: errors.length === 0, errors };
}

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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const baseRef = process.argv[2] ?? "HEAD";
  const prAuthor = process.env.PR_AUTHOR ?? "";
  const reviewers = (process.env.APPROVING_REVIEWERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const headRegistry = JSON.parse(readFileSync("registry/extensions.json", "utf8"));
  let baseRegistry = headRegistry;
  if (baseRef && !/^0+$/.test(baseRef)) {
    try {
      baseRegistry = JSON.parse(
        execFileSync("git", ["show", baseRef + ":registry/extensions.json"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      baseRegistry = { schemaVersion: 1, teamReviewers: headRegistry.teamReviewers, extensions: {} };
    }
  }
  const onDiskIds = readdirSync("extensions", { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
  const symlinks = onDiskIds.flatMap((id) => findSymlinks(join("extensions", id)));
  if (symlinks.length > 0) {
    for (const link of symlinks) console.error(`ERROR: 扩展目录禁止包含符号链接：${link}`);
    process.exit(1);
  }
  const manifestsByDir = Object.fromEntries(
    onDiskIds.map((id) => [
      id,
      JSON.parse(readFileSync(`extensions/${id}/package.json`, "utf8")).termo,
    ]),
  );
  const result = verifyPullRequest({
    baseRegistry,
    headRegistry,
    prAuthor,
    approvingReviewers: reviewers,
    onDiskIds,
    manifestsByDir,
  });
  if (!result.ok) {
    for (const error of result.errors) console.error("ERROR:", error);
    process.exit(1);
  }
  console.log("PR registry verification passed.");
}
