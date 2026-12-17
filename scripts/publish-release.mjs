import { createHash, createPrivateKey, sign as cryptoSign } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

const LFH_SIG = 0x04034b50;
const CDH_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const MAX_PACKAGE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const MAX_ENTRIES = 2_000;
const MAX_MANIFEST_BYTES = 512 * 1024;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?$/;
const FORBIDDEN_FIELDS = new Set([
  "official",
  "verified",
  "featured",
  "releaseVersion",
  "publisher",
  "owner",
  "maintainers",
  "installCount",
]);
const FORBIDDEN_BINARY_EXTS = [".node", ".dylib", ".so", ".dll", ".exe", ".bin", ".o", ".a"];
const FORBIDDEN_SECRET_EXTS = [".pem", ".key", ".p12", ".pfx"];
const FORBIDDEN_SOURCE_EXTS = [".ts", ".tsx", ".mts", ".cts"];
const FORBIDDEN_TOP_DIRS = new Set(["node_modules", ".git", "src", "tests"]);
const SCREENSHOT_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const ICON_MIME = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const own = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

function assertValidExtensionId(id) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    throw new Error(`无效的扩展 ID · ${String(id)}`);
  }
}

/**
 * Resolves a relative path strictly inside `baseDir`, rejecting any symlink along
 * every path component and verifying `realpathSync` containment.
 * Prevents secret exfiltration (e.g. symlink to /proc/self/environ) in the privileged publish job.
 */
function resolveSafeContainedPath(baseDir, relPath, expectKind) {
  const cleanRel = String(relPath).replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
  if (!cleanRel || cleanRel.startsWith("/") || /^[A-Za-z]:/.test(cleanRel)) {
    throw new Error(`非法相对路径 · ${relPath}`);
  }
  const segments = cleanRel.split("/");
  if (segments.some((s) => !s || s === "." || s === "..")) {
    throw new Error(`路径包含非法段 · ${relPath}`);
  }
  const realBase = realpathSync(baseDir);
  let current = realBase;
  for (let i = 0; i < segments.length; i++) {
    current = join(current, segments[i]);
    if (!existsSync(current)) return null;
    const stat = lstatSync(current);
    if (stat.isSymbolicLink()) {
      throw new Error(`禁止读取符号链接 · ${relPath}`);
    }
    const isLast = i === segments.length - 1;
    if (!isLast && !stat.isDirectory()) {
      throw new Error(`路径中间段不是目录 · ${relPath}`);
    }
    if (isLast) {
      if (expectKind === "file" && !stat.isFile()) {
        throw new Error(`目标不是普通文件 · ${relPath}`);
      }
      if (expectKind === "dir" && !stat.isDirectory()) {
        throw new Error(`目标不是普通目录 · ${relPath}`);
      }
    }
  }
  const realTarget = realpathSync(current);
  if (realTarget !== realBase && !realTarget.startsWith(realBase + sep)) {
    throw new Error(`路径越界 · ${relPath}`);
  }
  return realTarget;
}

export function readSafeRegularFile(baseDir, relPath) {
  const safePath = resolveSafeContainedPath(baseDir, relPath, "file");
  if (!safePath) return null;
  return readFileSync(safePath);
}

export function canonicalPlatforms(platforms) {
  const src =
    Array.isArray(platforms) && platforms.length > 0 ? platforms : ["darwin", "linux", "win32"];
  return [...new Set(src)].toSorted();
}

export function canonicalSigningPayload(payload) {
  return JSON.stringify({
    schema: "termo-extension-release-v1",
    extensionId: payload.extensionId,
    releaseVersion: payload.releaseVersion,
    api: 1,
    sourceCommit: payload.sourceCommit,
    contentSha256: payload.contentSha256,
    publisher: payload.publisher,
    official: payload.official,
    platforms: canonicalPlatforms(payload.platforms),
    minHostVersion: payload.minHostVersion ?? null,
  });
}

function decodePrivateKey(encoded) {
  const trimmed = encoded.trim();
  if (trimmed.includes("BEGIN PRIVATE KEY")) {
    return createPrivateKey(trimmed);
  }
  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return createPrivateKey({ key: Buffer.from(padded, "base64"), format: "der", type: "pkcs8" });
}

export function signReleasePayload(payload, privateKeyEncoded) {
  const key = decodePrivateKey(privateKeyEncoded);
  const message = Buffer.from(canonicalSigningPayload(payload), "utf8");
  const signature = cryptoSign(null, message, key);
  return signature.toString("base64url");
}

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function hasControlChar(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isSafeArchivePath(name) {
  if (!name || name.startsWith("/") || name.includes("\\") || hasControlChar(name)) return false;
  if (/^[A-Za-z]:/.test(name)) return false;
  return name.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

function isForbiddenEntryPath(path) {
  const lower = path.toLowerCase();
  const segments = lower.split("/");
  if (FORBIDDEN_TOP_DIRS.has(segments[0])) return `安装包禁止包含目录 ${segments[0]}/`;
  for (const seg of segments) {
    if (seg === ".env" || seg.startsWith(".env.")) return `安装包禁止包含环境文件 · ${path}`;
  }
  if (FORBIDDEN_BINARY_EXTS.some((ext) => lower.endsWith(ext)) || /\.so(?:\.\d+)+$/.test(lower)) {
    return `安装包禁止包含原生二进制文件 · ${path}`;
  }
  if (FORBIDDEN_SECRET_EXTS.some((ext) => lower.endsWith(ext))) {
    return `安装包禁止包含密钥文件 · ${path}`;
  }
  if (FORBIDDEN_SOURCE_EXTS.some((ext) => lower.endsWith(ext))) {
    return `安装包禁止包含未编译的 TypeScript 源码 · ${path}`;
  }
  return null;
}

function isNativeBinaryBuffer(bytes) {
  if (bytes.byteLength < 4) return false;
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  if (b0 === 0x7f && b1 === 0x45 && b2 === 0x4c && b3 === 0x46) return true;
  const be = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
  if (
    be === 0xfeedface ||
    be === 0xcefaedfe ||
    be === 0xfeedfacf ||
    be === 0xcffaedfe ||
    be === 0xcafebabe ||
    be === 0xbebafeca
  ) {
    return true;
  }
  if (b0 === 0x4d && b1 === 0x5a && bytes.byteLength >= 64) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const peOffset = view.getUint32(60, true);
    if (
      peOffset + 4 <= bytes.byteLength &&
      bytes[peOffset] === 0x50 &&
      bytes[peOffset + 1] === 0x45 &&
      bytes[peOffset + 2] === 0x00 &&
      bytes[peOffset + 3] === 0x00
    ) {
      return true;
    }
  }
  return false;
}

export function inspectPackageZip(bytes) {
  if (bytes.byteLength < 22 || bytes.byteLength > MAX_PACKAGE_BYTES) {
    throw new Error("安装包体积异常或不是有效 ZIP");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  const minEocd = Math.max(0, bytes.byteLength - 65_557);
  for (let pos = bytes.byteLength - 22; pos >= minEocd; pos--) {
    if (view.getUint32(pos, true) === EOCD_SIG) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen === bytes.byteLength) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset < 0) throw new Error("安装包缺少 ZIP 尾部目录");

  const diskNum = view.getUint16(eocdOffset + 4, true);
  const cdDisk = view.getUint16(eocdOffset + 6, true);
  const diskEntries = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (
    diskNum !== 0 ||
    cdDisk !== 0 ||
    diskEntries !== totalEntries ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new Error("不支持分卷或 ZIP64 安装包");
  }
  if (totalEntries === 0 || totalEntries > MAX_ENTRIES || cdOffset + cdSize !== eocdOffset) {
    throw new Error("安装包中心目录无效");
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const seenLower = new Set();
  const filePaths = new Set();
  const intervals = [];
  let totalUncompressed = 0;
  let cursor = cdOffset;
  let pkgBytes = null;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > eocdOffset || view.getUint32(cursor, true) !== CDH_SIG) {
      throw new Error("安装包中心目录条目损坏");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const extAttrs = view.getUint32(cursor + 38, true);
    const lfhOffset = view.getUint32(cursor + 42, true);

    if ((flags & 0x0001) !== 0 || (flags & 0x0008) !== 0) {
      throw new Error("安装包禁止加密条目或流式数据描述符");
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`安装包使用了不支持的压缩方式（${method}）`);
    }
    if (method === 0 && compSize !== uncompSize) {
      throw new Error("安装包未压缩条目大小不一致");
    }
    if (cursor + 46 + nameLen + extraLen + commentLen > eocdOffset) {
      throw new Error("安装包中心目录条目越界");
    }
    const rawName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    const unixMode = (extAttrs >>> 16) & 0o170000;
    if (unixMode !== 0 && unixMode !== 0o100000 && unixMode !== 0o040000) {
      throw new Error(`安装包禁止包含符号链接或特殊设备文件 · ${rawName}`);
    }

    const isDir = rawName.endsWith("/");
    const cleanName = isDir ? rawName.slice(0, -1) : rawName;
    if (!isSafeArchivePath(cleanName)) throw new Error(`安装包包含非法路径 · ${rawName}`);
    const lower = cleanName.toLowerCase();
    if (seenLower.has(lower)) throw new Error(`安装包包含重复路径 · ${rawName}`);
    seenLower.add(lower);

    if (lfhOffset + 30 > cdOffset || view.getUint32(lfhOffset, true) !== LFH_SIG) {
      throw new Error(`安装包本地文件头损坏 · ${rawName}`);
    }
    const lfhFlags = view.getUint16(lfhOffset + 6, true);
    const lfhMethod = view.getUint16(lfhOffset + 8, true);
    const lfhCrc = view.getUint32(lfhOffset + 14, true);
    const lfhCompSize = view.getUint32(lfhOffset + 18, true);
    const lfhUncompSize = view.getUint32(lfhOffset + 22, true);
    const lfhNameLen = view.getUint16(lfhOffset + 26, true);
    const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
    if (
      lfhFlags !== flags ||
      lfhMethod !== method ||
      lfhCrc !== expectedCrc ||
      lfhCompSize !== compSize ||
      lfhUncompSize !== uncompSize ||
      lfhNameLen !== nameLen
    ) {
      throw new Error(`安装包文件头与中心目录不一致 · ${rawName}`);
    }
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) throw new Error(`安装包数据越界 · ${rawName}`);
    const lfhName = decoder.decode(bytes.subarray(lfhOffset + 30, lfhOffset + 30 + lfhNameLen));
    if (lfhName !== rawName) throw new Error(`安装包文件名与中心目录不一致 · ${rawName}`);
    intervals.push([lfhOffset, dataEnd]);

    if (isDir) {
      if (compSize !== 0 || uncompSize !== 0) {
        throw new Error(`安装包目录条目不得包含数据 · ${rawName}`);
      }
      continue;
    }

    const forbidden = isForbiddenEntryPath(cleanName);
    if (forbidden) throw new Error(forbidden);

    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error("安装包解压后总体积超出 100 MiB 上限");
    }
    if (cleanName === "package.json" && uncompSize > MAX_MANIFEST_BYTES) {
      throw new Error("package.json 超出体积限制");
    }

    const rawSlice = bytes.subarray(dataStart, dataEnd);
    const remainingBudget = MAX_TOTAL_UNCOMPRESSED_BYTES - (totalUncompressed - uncompSize);
    const decoded =
      method === 0
        ? rawSlice
        : new Uint8Array(
            inflateRawSync(rawSlice, {
              maxOutputLength: Math.min(uncompSize + 1, remainingBudget),
            }),
          );
    if (decoded.byteLength !== uncompSize || crc32(decoded) !== expectedCrc) {
      throw new Error(`安装包条目校验失败 · ${cleanName}`);
    }
    if (isNativeBinaryBuffer(decoded)) {
      throw new Error(`安装包禁止包含原生可执行文件 · ${cleanName}`);
    }
    filePaths.add(cleanName);
    if (cleanName === "package.json") pkgBytes = decoded;
  }

  if (cursor !== eocdOffset) throw new Error("安装包中心目录存在未解析尾部数据");

  intervals.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < intervals.length; i++) {
    if (intervals[i][0] < intervals[i - 1][1]) throw new Error("安装包包含重叠的数据区间");
  }
  for (const path of filePaths) {
    const parts = path.split("/");
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
      if (filePaths.has(prefix)) throw new Error(`安装包存在文件与目录路径冲突 · ${path}`);
    }
  }

  if (!pkgBytes) throw new Error("安装包缺少根目录 package.json");
  const pkg = JSON.parse(decoder.decode(pkgBytes));
  const termo = pkg?.termo;
  if (!termo || typeof termo !== "object" || Array.isArray(termo)) {
    throw new Error("安装包缺少 termo 清单");
  }
  for (const field of FORBIDDEN_FIELDS) {
    if (Object.hasOwn(termo, field) && termo[field] !== undefined) {
      throw new Error(`安装包清单禁止自行声明市场托管字段 "${field}"`);
    }
  }
  if (termo.minHostVersion !== undefined) {
    if (typeof termo.minHostVersion !== "string" || !SEMVER_PATTERN.test(termo.minHostVersion)) {
      throw new Error("安装包清单 minHostVersion 必须为有效语义化版本");
    }
  }

  const declared = [];
  if (typeof termo.backend === "string") declared.push(termo.backend);
  if (typeof termo.icon === "string") declared.push(termo.icon);
  for (const listKey of ["pages", "panels", "editors"]) {
    if (!Array.isArray(termo[listKey])) continue;
    for (const item of termo[listKey]) {
      if (item && typeof item === "object" && typeof item.entry === "string") {
        declared.push(item.entry);
      }
    }
  }
  for (const entryPath of declared) {
    const clean = entryPath.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
    if (!isSafeArchivePath(clean) || !filePaths.has(clean)) {
      throw new Error(`安装包缺少清单声明的入口文件 · ${entryPath}`);
    }
  }
  return termo;
}

function collectAssets(extDir, termo) {
  let icon = null;
  if (typeof termo.icon === "string" && termo.icon.trim()) {
    const iconBytes = readSafeRegularFile(extDir, termo.icon);
    if (iconBytes) {
      const ext = extname(termo.icon).toLowerCase();
      const mime = own(ICON_MIME, ext);
      if (mime) {
        icon = {
          filename: `icon${ext}`,
          bytes: iconBytes,
          contentType: mime,
        };
      }
    }
  }

  const screenshots = [];
  const shotsDir = resolveSafeContainedPath(extDir, "metadata/screenshots", "dir");
  if (shotsDir) {
    for (const entry of readdirSync(shotsDir, { withFileTypes: true }).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.isSymbolicLink()) {
        throw new Error(`禁止读取截图符号链接 · metadata/screenshots/${entry.name}`);
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!SCREENSHOT_EXTS.has(ext)) continue;
      const bytes = readSafeRegularFile(extDir, `metadata/screenshots/${entry.name}`);
      if (bytes) {
        screenshots.push({
          filename: entry.name,
          bytes,
          contentType: ICON_MIME[ext],
        });
      }
    }
  }
  return { icon, screenshots };
}

function buildRepoUrls(repository, extensionId) {
  if (!repository) return { sourceUrl: null, issuesUrl: null };
  return {
    sourceUrl: `https://github.com/${repository}/tree/main/extensions/${extensionId}`,
    issuesUrl: `https://github.com/${repository}/issues`,
  };
}

function stableEqual(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export async function publishRuntimeExtension({
  repoRoot,
  artifactsDir,
  extensionId,
  sourceCommit,
  repository,
  cloudUrl,
  publishToken,
  signingKeyId,
  signingPrivateKey,
  fetchImpl = fetch,
}) {
  assertValidExtensionId(extensionId);
  const registryBytes = readSafeRegularFile(repoRoot, "registry/extensions.json");
  if (!registryBytes) throw new Error("缺少 registry/extensions.json");
  const registry = JSON.parse(registryBytes.toString("utf8"));
  const entry = own(registry.extensions, extensionId);
  if (!entry || entry.status !== "active") {
    throw new Error(`扩展 "${extensionId}" 未在 registry 中处于 active 状态`);
  }

  const primaryRelPkg = `ext-pkg-${extensionId}/${extensionId}.termoext`;
  const altRelPkg = `${extensionId}/${extensionId}.termoext`;
  const pkgBytes =
    readSafeRegularFile(artifactsDir, primaryRelPkg) ??
    readSafeRegularFile(artifactsDir, altRelPkg);
  const provBytes =
    readSafeRegularFile(artifactsDir, `ext-pkg-${extensionId}/provenance.json`) ??
    readSafeRegularFile(artifactsDir, `${extensionId}/provenance.json`);

  if (!pkgBytes || !provBytes) {
    throw new Error(`缺少扩展 "${extensionId}" 的构建产物或 provenance.json`);
  }
  const provenance = JSON.parse(provBytes.toString("utf8"));
  if (provenance.extensionId !== extensionId || provenance.sourceCommit !== sourceCommit) {
    throw new Error(`扩展 "${extensionId}" 的构建来源与提交 ${sourceCommit} 不一致`);
  }

  const extDir = resolveSafeContainedPath(repoRoot, `extensions/${extensionId}`, "dir");
  if (!extDir) throw new Error(`缺少扩展目录 extensions/${extensionId}`);
  const sourcePkgBytes = readSafeRegularFile(extDir, "package.json");
  if (!sourcePkgBytes) throw new Error(`缺少 extensions/${extensionId}/package.json`);
  const sourcePkg = JSON.parse(sourcePkgBytes.toString("utf8"));
  const sourceTermo = sourcePkg.termo;
  const pkgTermo = inspectPackageZip(pkgBytes);

  if (pkgTermo.id !== extensionId || sourceTermo?.id !== extensionId) {
    throw new Error(`安装包 ID 与扩展目录 "${extensionId}" 不一致`);
  }
  if (pkgTermo.api !== 1 || sourceTermo?.api !== 1) {
    throw new Error(`扩展 "${extensionId}" API 版本必须为 1`);
  }

  const platforms = canonicalPlatforms(pkgTermo.platforms);
  if (JSON.stringify(platforms) !== JSON.stringify(canonicalPlatforms(sourceTermo.platforms))) {
    throw new Error("安装包 platforms 与源码清单不一致");
  }
  const minHostVersion = pkgTermo.minHostVersion ?? null;
  if (minHostVersion !== (sourceTermo.minHostVersion ?? null)) {
    throw new Error("安装包 minHostVersion 与源码清单不一致");
  }
  if (
    !stableEqual(pkgTermo.displayName, sourceTermo.displayName) ||
    !stableEqual(pkgTermo.description ?? "", sourceTermo.description ?? "") ||
    !stableEqual(pkgTermo.categories ?? [], sourceTermo.categories ?? []) ||
    !stableEqual(pkgTermo.keywords ?? [], sourceTermo.keywords ?? []) ||
    !stableEqual(pkgTermo.icon ?? null, sourceTermo.icon ?? null)
  ) {
    throw new Error("安装包展示清单与源码 package.json 不一致");
  }

  const contentSha256 = sha256Hex(pkgBytes);
  const baseUrl = cloudUrl.replace(/\/+$/, "");
  const authHeaders = { Authorization: `Bearer ${publishToken}` };

  // Step 1: Query Cloud for idempotent status or next monotonic releaseVersion.
  const planRes = await fetchImpl(`${baseUrl}/api/v1/market/publish/plan`, {
    method: "POST",
    headers: { ...authHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ extensionId, sourceCommit, contentSha256 }),
  });
  if (!planRes.ok) {
    throw new Error(`查询发布计划失败（HTTP ${planRes.status}）：${await planRes.text()}`);
  }
  const plan = await planRes.json();
  if (plan.status === "already-published") {
    return { status: "already-published", release: plan.release };
  }

  // Step 2: Sign canonical release payload with isolated Ed25519 private key.
  const releaseVersion = plan.nextReleaseVersion;
  const signature = signReleasePayload(
    {
      extensionId,
      releaseVersion,
      sourceCommit,
      contentSha256,
      publisher: entry.owner,
      official: Boolean(entry.official),
      platforms,
      minHostVersion,
    },
    signingPrivateKey,
  );

  // Step 3: Assemble multipart form with package + display assets and publish to Cloud (R2 -> D1).
  const readmeBytes = readSafeRegularFile(extDir, "README.md");
  const changelogBytes = readSafeRegularFile(extDir, "CHANGELOG.md");
  const readme = readmeBytes ? readmeBytes.toString("utf8") : "";
  const changelog = changelogBytes ? changelogBytes.toString("utf8") : "";
  const { icon, screenshots } = collectAssets(extDir, sourceTermo);
  const urls = buildRepoUrls(repository, extensionId);

  const metadata = {
    extensionId,
    releaseVersion,
    api: 1,
    sourceCommit,
    contentSha256,
    signature,
    keyId: signingKeyId,
    publisher: entry.owner,
    maintainers: entry.maintainers,
    official: Boolean(entry.official),
    displayName: sourceTermo.displayName,
    description: sourceTermo.description ?? "",
    categories: sourceTermo.categories ?? [],
    keywords: sourceTermo.keywords ?? [],
    platforms,
    minHostVersion,
    readme,
    changelog,
    sourceUrl: urls.sourceUrl,
    issuesUrl: urls.issuesUrl,
    clearIcon: !icon,
    clearScreenshots: screenshots.length === 0,
  };

  const form = new FormData();
  form.set("metadata", JSON.stringify(metadata));
  form.set("package", new File([pkgBytes], `${extensionId}.termoext`, { type: "application/zip" }));
  if (icon) {
    form.set("icon", new File([icon.bytes], icon.filename, { type: icon.contentType }));
  }
  for (const shot of screenshots) {
    form.append("screenshot", new File([shot.bytes], shot.filename, { type: shot.contentType }));
  }

  const pubRes = await fetchImpl(`${baseUrl}/api/v1/market/publish`, {
    method: "POST",
    headers: authHeaders,
    body: form,
  });
  if (!pubRes.ok) {
    throw new Error(`发布扩展 "${extensionId}" 失败（HTTP ${pubRes.status}）：${await pubRes.text()}`);
  }
  return await pubRes.json();
}

export async function publishMetadataUpdate({
  repoRoot,
  extensionId,
  sourceCommit,
  repository,
  cloudUrl,
  publishToken,
  fetchImpl = fetch,
}) {
  assertValidExtensionId(extensionId);
  const registryBytes = readSafeRegularFile(repoRoot, "registry/extensions.json");
  if (!registryBytes) throw new Error("缺少 registry/extensions.json");
  const registry = JSON.parse(registryBytes.toString("utf8"));
  const entry = own(registry.extensions, extensionId);
  if (!entry) throw new Error(`扩展 "${extensionId}" 未在 registry 中登记`);

  const form = new FormData();
  let metadata;

  if (entry.status === "delisted") {
    // Delisted extensions have their directory removed from extensions/; sync delisted status to Cloud.
    metadata = {
      extensionId,
      sourceCommit,
      publisher: entry.owner,
      maintainers: entry.maintainers,
      official: Boolean(entry.official),
      status: "delisted",
    };
  } else {
    const extDir = resolveSafeContainedPath(repoRoot, `extensions/${extensionId}`, "dir");
    if (!extDir) throw new Error(`缺少扩展目录 extensions/${extensionId}`);
    const sourcePkgBytes = readSafeRegularFile(extDir, "package.json");
    if (!sourcePkgBytes) throw new Error(`缺少 extensions/${extensionId}/package.json`);
    const sourcePkg = JSON.parse(sourcePkgBytes.toString("utf8"));
    const sourceTermo = sourcePkg.termo;
    const readmeBytes = readSafeRegularFile(extDir, "README.md");
    const changelogBytes = readSafeRegularFile(extDir, "CHANGELOG.md");
    const readme = readmeBytes ? readmeBytes.toString("utf8") : "";
    const changelog = changelogBytes ? changelogBytes.toString("utf8") : "";
    const { icon, screenshots } = collectAssets(extDir, sourceTermo);
    const urls = buildRepoUrls(repository, extensionId);

    metadata = {
      extensionId,
      sourceCommit,
      publisher: entry.owner,
      maintainers: entry.maintainers,
      official: Boolean(entry.official),
      status: entry.status,
      displayName: sourceTermo.displayName,
      description: sourceTermo.description ?? "",
      categories: sourceTermo.categories ?? [],
      keywords: sourceTermo.keywords ?? [],
      readme,
      changelog,
      sourceUrl: urls.sourceUrl,
      issuesUrl: urls.issuesUrl,
      clearIcon: !icon,
      clearScreenshots: screenshots.length === 0,
    };

    if (icon) {
      form.set("icon", new File([icon.bytes], icon.filename, { type: icon.contentType }));
    }
    for (const shot of screenshots) {
      form.append("screenshot", new File([shot.bytes], shot.filename, { type: shot.contentType }));
    }
  }

  form.set("metadata", JSON.stringify(metadata));

  const baseUrl = cloudUrl.replace(/\/+$/, "");
  const res = await fetchImpl(`${baseUrl}/api/v1/market/metadata`, {
    method: "POST",
    headers: { Authorization: `Bearer ${publishToken}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`更新扩展 "${extensionId}" 展示资料失败（HTTP ${res.status}）：${await res.text()}`);
  }
  return await res.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const repoRoot = process.cwd();
  const sourceCommit = process.env.SOURCE_COMMIT ?? "";
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const artifactsDir = process.env.ARTIFACTS_DIR ?? "downloaded-artifacts";
  const cloudUrl = process.env.MARKET_CLOUD_URL ?? "";
  const publishToken = process.env.MARKET_PUBLISH_TOKEN ?? "";
  const signingKeyId = process.env.MARKET_SIGNING_KEY_ID ?? "v1";
  const signingPrivateKey = process.env.MARKET_SIGNING_PRIVATE_KEY ?? "";

  if (!sourceCommit || !cloudUrl || !publishToken || !signingPrivateKey) {
    console.error("Missing required publish environment variables.");
    process.exit(1);
  }

  const runtimeMatrix = JSON.parse(process.env.RUNTIME_MATRIX ?? "[]");
  const metadataOnly = JSON.parse(process.env.METADATA_ONLY ?? "[]");

  for (const item of runtimeMatrix) {
    const result = await publishRuntimeExtension({
      repoRoot,
      artifactsDir,
      extensionId: item.id,
      sourceCommit,
      repository,
      cloudUrl,
      publishToken,
      signingKeyId,
      signingPrivateKey,
    });
    console.log(`Published runtime release for ${item.id}:`, JSON.stringify(result));
  }

  for (const id of metadataOnly) {
    const result = await publishMetadataUpdate({
      repoRoot,
      extensionId: id,
      sourceCommit,
      repository,
      cloudUrl,
      publishToken,
    });
    console.log(`Updated display metadata for ${id}:`, JSON.stringify(result.extension?.id ?? id));
  }
}
