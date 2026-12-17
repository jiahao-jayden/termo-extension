import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";
import { inspectPackageZip } from "./publish-release.mjs";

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

export function writeDeterministicZip(entries) {
  const encoder = new TextEncoder();
  const sorted = [...entries].toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of sorted) {
    const nameBytes = encoder.encode(name);
    const compressed = new Uint8Array(deflateRawSync(data));
    const useDeflate = compressed.byteLength < data.byteLength;
    const payload = useDeflate ? compressed : data;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(data);

    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, payload.byteLength, true);
    lv.setUint32(22, data.byteLength, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lfh.set(nameBytes, 30);
    localParts.push(lfh, payload);

    const cdh = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 0x0314, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, payload.byteLength, true);
    cv.setUint32(24, data.byteLength, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint32(38, (0o100644 << 16) >>> 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    centralParts.push(cdh);

    offset += lfh.byteLength + payload.byteLength;
  }

  const cdSize = centralParts.reduce((sum, p) => sum + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, sorted.length, true);
  ev.setUint16(10, sorted.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + eocd.byteLength);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  return out;
}

function collectRegularFiles(rootDir, prefix = "") {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) throw new Error(`禁止打包符号链接 · ${full}`);
      if (stat.isDirectory()) {
        walk(full);
      } else if (stat.isFile()) {
        if (entry.name === ".DS_Store" || entry.name.endsWith(".termoext")) continue;
        const rel = relative(rootDir, full).split(sep).join("/");
        const name = prefix ? `${prefix}/${rel}` : rel;
        out.push({ name, data: new Uint8Array(readFileSync(full)) });
      }
    }
  };
  walk(rootDir);
  return out;
}

export function packageExtensionDirectory(extDir, outFile) {
  const root = resolve(extDir);
  const distDir = join(root, "dist");
  rmSync(distDir, { recursive: true, force: true });

  execFileSync("bun", ["run", "build"], { cwd: root, stdio: "inherit" });
  if (!existsSync(join(distDir, "package.json"))) {
    throw new Error(`构建输出缺少 dist/package.json · ${root}`);
  }

  const entries = new Map();
  for (const file of collectRegularFiles(distDir)) {
    entries.set(file.name, file.data);
  }
  const assetsDir = join(root, "assets");
  if (existsSync(assetsDir) && lstatSync(assetsDir).isDirectory()) {
    for (const file of collectRegularFiles(assetsDir, "assets")) {
      if (!entries.has(file.name)) entries.set(file.name, file.data);
    }
  }

  const zipBytes = writeDeterministicZip(
    [...entries.entries()].map(([name, data]) => ({ name, data })),
  );
  // Post-build self-check using the exact same archive validator as the isolated publisher.
  inspectPackageZip(zipBytes);

  const resolvedOut = resolve(outFile);
  mkdirSync(dirname(resolvedOut), { recursive: true });
  writeFileSync(resolvedOut, zipBytes);
  return { outPath: resolvedOut, size: zipBytes.byteLength };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const extDir = process.argv[2];
  const outFile = process.argv[3];
  if (!extDir || !outFile) {
    console.error("Usage: node scripts/package-extension.mjs <extDir> <outFile>");
    process.exit(1);
  }
  const result = packageExtensionDirectory(extDir, outFile);
  console.log(JSON.stringify(result));
}
