import type { MeetingAudioChunkRef } from "../../src/session/types";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { mixRecording } from "../../src/audio/playback";
import { recordingFiles } from "../../src/audio/files";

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

it("mixes overlapping PCM on the same timeline and preserves a single-track tail", async () => {
  const chunk = { seq: 1, startMs: 0, durationMs: 1, rms: 0.1 };
  const mix = await mixRecording(
    [
      { ...chunk, track: "me", path: "a" },
      { ...chunk, track: "remote", path: "b" },
      { ...chunk, track: "me", path: "c", seq: 2, startMs: 1 },
    ],
    async (path) => wave(path === "a" ? 20000 : 15000),
  );
  expect(mix.readUInt32LE(40)).toBe(64);
  expect(mix.readUInt32LE(4)).toBe(mix.length - 8);
  expect(mix.readInt16LE(44)).toBe(32767);
  expect(mix.readInt16LE(76)).toBe(15000);
});

it("rejects paths from extension state outside the recording directory", async () => {
  const files = recordingFiles("/tmp/meeting-test");
  await expect(files.readAudio("/tmp/other/file.wav")).rejects.toThrow("路径无效");
  await expect(files.deleteFile("/tmp/other/file.wav")).rejects.toThrow("路径无效");
});

it.runIf(process.platform === "darwin")(
  "round-trips synthetic dual-track PCM through lossless M4A without opening a device",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "termo-meeting-"));
    try {
      const files = recordingFiles(dir);
      const root = files.outputDir(randomUUID());
      await mkdir(root);
      const chunks: MeetingAudioChunkRef[] = [];
      for (const track of ["me", "remote"] as const)
        for (let seq = 1; seq <= 2; seq++) {
          const path = join(root, track + "-" + seq + ".wav");
          const data = wave(track === "me" ? 1000 : 2000);
          await writeFile(path, data);
          chunks.push({ track, seq, path, durationMs: 1, startMs: seq - 1, rms: 0.5 });
        }
      const archived = await files.archive!(chunks);
      expect(archived).toHaveLength(2);
      expect(archived[0].path).toMatch(/\.m4a$/);
      const mix = await mixRecording(archived, files.readAudio);
      expect(mix.readInt16LE(44)).toBe(3000);
      expect(mix.readUInt32LE(40)).toBe(64);
      for (const part of archived) await files.deleteFile(part.path);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
