import { randomUUID } from "node:crypto";
import {
  realpathSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { transfer } from "../../scripts/transfer";
import { recordingFiles } from "../../src/audio/files";
import { mixRecording } from "../../src/audio/playback";
import { MeetingManager, type MeetingManagerDeps } from "../../src/session/manager";
import type { MeetingRecord } from "../../src/session/types";

function wave(value: number) {
  const bytes = Buffer.alloc(44 + 32);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(32, 40);
  for (let i = 44; i < bytes.length; i += 2) bytes.writeInt16LE(value, i);
  return bytes;
}

it("moves only meeting content, rejects damaged audio atomically, searches and plays imported chunks", async () => {
  const dir = mkdtempSync(join(tmpdir(), "transfer-"));
  const db = new DatabaseSync(join(dir, "termo.sqlite"));
  try {
    const backup = join(dir, "export");
    const from = randomUUID(),
      to = randomUUID(),
      id = randomUUID();
    const root = join(realpathSync(dir), "extensions", ".data", to);
    const filename = "remote-0001.wav";
    mkdirSync(join(dir, "meeting-notes", id), { recursive: true });
    const path = join(dir, "meeting-notes", id, filename);
    writeFileSync(path, wave(90));
    db.exec(
      "CREATE TABLE extension_installations(installation_id TEXT,extension_id TEXT, normalized_source TEXT);CREATE TABLE extension_state(installation_id TEXT,key TEXT,value_json TEXT,updated_at INTEGER, PRIMARY KEY(installation_id,key))",
    );
    const install = db.prepare("INSERT INTO extension_installations VALUES (?,'meeting-notes',?)");
    install.run(from, "builtin:meeting-notes");
    install.run(to, "market:meeting-notes");
    const entry = {
      id,
      status: "ready",
      timing: "manual",
      startedAt: 1,
      durationMs: 1,
      apiKey: "test-secret",
      error: "sensitive",
      audioChunks: [{ track: "remote", seq: 1, path, startMs: 0, durationMs: 1, rms: 0.1 }],
      transcript: [
        { id, track: "remote", speaker: "a", text: "验收", startMs: 0, endMs: 1, isFinal: true },
      ],
      notes: {
        title: "总结",
        summary: "完成",
        decisions: [],
        actionItems: [],
        generatedAt: 1,
        secret: "test-secret",
      },
    };
    const insert = db.prepare("INSERT INTO extension_state VALUES (?,'meetings:v1',?,1)");
    const data = JSON.stringify([entry]);
    insert.run(from, data);
    insert.run(to, '[{"id":"existing","transcript":[]}]');
    const get = (key: string) =>
      String(
        db.prepare("SELECT value_json FROM extension_state WHERE installation_id=?").get(key)
          ?.value_json,
      );
    expect(transfer("export", dir, backup)).toBe(1);
    expect(readFileSync(join(backup, "meetings.json"), "utf8")).not.toMatch(
      /test-secret|sensitive|meeting-notes/,
    );
    const saved = join(backup, id, filename);
    writeFileSync(saved, wave(10));
    expect(() => transfer("import", dir, backup)).toThrow(/校验/);
    expect(existsSync(join(root, id))).toBe(false);
    expect(JSON.parse(get(to))).toHaveLength(1);
    writeFileSync(saved, wave(90));
    expect(transfer("import", dir, backup)).toBe(1);
    const result = JSON.parse(get(to)) as MeetingRecord[];
    expect(result).toHaveLength(2);
    expect(result[1].notes?.title).toBe("总结");
    const files = recordingFiles(root);
    const audio = await mixRecording(result[1].audioChunks, files.readAudio);
    expect(audio.readInt16LE(44)).toBe(90);
    const manager = new MeetingManager({
      storage: { get: async () => result },
      settings: async () => ({ audioRetentionDays: 30 }),
      runtime: { onEvent: () => () => {}, watch: async () => {} },
    } as unknown as MeetingManagerDeps);
    await manager.start();
    expect(manager.listMeetings({ search: "验收" })[0].id).toBe(id);
    expect(manager.getMeeting(id)?.audioChunks).toHaveLength(1);
    await manager.dispose();
    expect(() => transfer("import", dir, backup)).toThrow(/同 ID/);
    expect(get(from)).toBe(data);
    expect(readFileSync(path)).toEqual(wave(90));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
