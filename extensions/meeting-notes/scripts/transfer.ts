import { createHash } from "node:crypto";
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  closeSync,
  readSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { Type } from "typebox";
import { Value } from "typebox/value";

const track = Type.Union([Type.Literal("me"), Type.Literal("remote")]);
const string = Type.String();
const number = Type.Number({ minimum: 0 });
const records = Type.Array(
  Type.Object({
    id: Type.String({ pattern: "^[a-f0-9-]{36}$" }),
    app: Type.Optional(string),
    status: Type.Union(["ready", "failed", "recorded"].map((value) => Type.Literal(value))),
    timing: Type.Union([Type.Literal("manual"), Type.Literal("realtime")]),
    startedAt: number,
    endedAt: Type.Optional(number),
    durationMs: number,
    audioDeleted: Type.Optional(Type.Boolean()),
    audioSavedAt: Type.Optional(number),
    audioChunks: Type.Array(
      Type.Object({
        track,
        seq: number,
        path: string,
        startMs: number,
        durationMs: number,
        rms: Type.Number(),
        transcribed: Type.Optional(Type.Boolean()),
      }),
    ),
    transcript: Type.Array(
      Type.Object({
        id: string,
        track,
        speaker: string,
        text: string,
        startMs: number,
        endMs: number,
        isFinal: Type.Boolean(),
      }),
    ),
    notes: Type.Optional(
      Type.Object({
        title: string,
        summary: string,
        decisions: Type.Array(string),
        generatedAt: number,
        provider: Type.Optional(string),
        actionItems: Type.Array(
          Type.Object({ id: string, text: string, owner: Type.Optional(string) }),
        ),
      }),
    ),
  }),
);

function parse(value: unknown) {
  if (!Value.Check(records, value)) throw new Error("请先结束录音和转写，并确认会议记录格式完整");
  if (new Set(value.map((item) => item.id)).size !== value.length) throw new Error("会议 ID 重复");
  Value.Clean(records, value);
  return value;
}

function digest(file: string) {
  const hash = createHash("sha256");
  const fd = openSync(file, "r");
  try {
    const bytes = Buffer.alloc(65536);
    for (let count = readSync(fd, bytes); count; count = readSync(fd, bytes))
      hash.update(bytes.subarray(0, count));
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}

function file(root: string, path: string) {
  const target = join(root, path);
  if (realpathSync(target) !== target || !lstatSync(target).isFile())
    throw new Error("无法读取安全的本地文件 · " + path);
  return target;
}

function installation(db: DatabaseSync, source: string) {
  const row = db
    .prepare(
      "SELECT installation_id FROM extension_installations WHERE extension_id='meeting-notes' AND normalized_source=?",
    )
    .get(source + ":meeting-notes");
  const id = row?.installation_id;
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id))
    throw new Error("找不到会议纪要安装，请检查数据目录和安装来源");
  const value = db
    .prepare("SELECT value_json FROM extension_state WHERE installation_id=? AND key='meetings:v1'")
    .get(id)?.value_json;
  return { id, rows: JSON.parse(String(value ?? "[]")) as unknown };
}

function privateDirectory(path: string) {
  mkdirSync(path, { mode: 0o700 });
}

export function transfer(mode: "export" | "import", dataDir: string, folder: string) {
  const data = realpathSync(dataDir);
  const exporting = mode === "export";
  const db = new DatabaseSync(file(data, "termo.sqlite"), { readOnly: exporting });
  const created: string[] = [];
  try {
    if (!exporting) db.exec("BEGIN IMMEDIATE");
    const { id, rows } = installation(db, exporting ? "builtin" : "market");
    const root = resolve(folder);
    const hashes: Record<string, string> = {};
    let meetings: ReturnType<typeof parse>;
    const existing = new Set<string>();
    if (exporting) {
      meetings = parse(rows);
      if (!meetings.length) throw new Error("未找到可导出的会议");
      privateDirectory(root);
      created.push(root);
    } else {
      const archive = realpathSync(root);
      meetings = parse(JSON.parse(readFileSync(file(archive, "meetings.json"), "utf8")));
      const checksums: unknown = JSON.parse(readFileSync(file(archive, "audio.json"), "utf8"));
      if (
        !Value.Check(
          Type.Record(Type.String(), Type.String({ pattern: "^[0-9a-f]{64}$" })),
          checksums,
        )
      )
        throw new Error("录音校验清单无效");
      Object.assign(hashes, checksums);
      if (!Array.isArray(rows)) throw new Error("新安装的记录格式无效");
      for (const row of rows) existing.add(row.id);
    }
    const source = exporting ? join(data, "meeting-notes") : realpathSync(root);
    let dest = realpathSync(root);
    if (!exporting) {
      dest = join(data, "extensions", ".data", id);
      for (const dir of [join(data, "extensions"), join(data, "extensions", ".data"), dest]) {
        if (!existsSync(dir)) privateDirectory(dir);
        if (realpathSync(dir) !== dir) throw new Error("安装目录不能是符号链接");
      }
    }
    for (const meeting of meetings) {
      if (existing.has(meeting.id))
        throw new Error("目标已有同 ID 会议，已取消全部导入 · " + meeting.id);
      if (!meeting.audioChunks.length) continue;
      if (!exporting) meeting.audioSavedAt = Date.now();
      const output = join(dest, meeting.id);
      privateDirectory(output);
      created.push(output);
      for (const chunk of meeting.audioChunks) {
        const name = basename(chunk.path);
        if (!/^(me|remote)-\d+\.(wav|m4a)$/.test(name)) throw new Error("录音文件名无效");
        const relative = join(meeting.id, name);
        if (
          exporting
            ? resolve(chunk.path) !== join(source, relative) &&
              realpathSync(chunk.path) !== join(source, relative)
            : chunk.path !== relative
        )
          throw new Error("录音路径与会议不匹配");
        const target = join(dest, relative);
        copyFileSync(file(source, relative), target, constants.COPYFILE_EXCL);
        const sha = digest(target);
        if (exporting) hashes[relative] = sha;
        else if (hashes[relative] !== sha)
          throw new Error("录音校验失败，请重新导出 · " + relative);
        chunk.path = exporting ? relative : target;
      }
    }
    if (exporting) {
      writeFileSync(join(dest, "meetings.json"), JSON.stringify(meetings), {
        mode: 0o600,
        flag: "wx",
      });
      writeFileSync(join(dest, "audio.json"), JSON.stringify(hashes), { mode: 0o600, flag: "wx" });
    } else {
      if (!Array.isArray(rows)) throw new Error("无效的目标数据");
      db.prepare(
        "INSERT INTO extension_state (installation_id,key,value_json,updated_at) VALUES (?,'meetings:v1',?,?) ON CONFLICT(installation_id,key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",
      ).run(id, JSON.stringify([...rows, ...meetings]), Date.now());
      db.exec("COMMIT");
    }
    return meetings.length;
  } catch (error) {
    for (const path of created.reverse()) rmSync(path, { recursive: true, force: true });
    throw error;
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , mode, dir, folder] = process.argv;
  if ((mode !== "export" && mode !== "import") || !dir || !folder)
    throw new Error("node scripts/transfer.ts export|import <主机数据目录> <导出目录>");
  console.log("处理会议数", transfer(mode, dir, folder));
}
