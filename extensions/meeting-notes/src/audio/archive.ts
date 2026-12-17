import { execFile } from "node:child_process";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { MeetingAudioChunkRef } from "../session/types";
import { mixRecording } from "./playback";

const convert = promisify(execFile);
const options = { timeout: 30000 };

export async function decodeArchive(path: string) {
  const temp = await mkdtemp(join(dirname(path), ".decode-"));
  try {
    const output = join(temp, "recording.wav");
    await convert("/usr/bin/afconvert", ["-f", "WAVE", "-d", "LEI16", path, output], options);
    const bytes = await readFile(output);
    // AudioToolbox inserts metadata and padding before the data chunk.
    let format: Buffer | undefined;
    for (let at = 12; at + 8 <= bytes.length; ) {
      const kind = bytes.toString("ascii", at, at + 4);
      const size = bytes.readUInt32LE(at + 4);
      if (at + 8 + size > bytes.length) break;
      if (kind === "fmt " && size >= 16) {
        const encoding = bytes.readUInt16LE(at + 8);
        const extensiblePcm =
          encoding === 0xfffe && size >= 40 && bytes.readUInt32LE(at + 32) === 1;
        if (encoding !== 1 && !extensiblePcm) break;
        format = Buffer.from(bytes.subarray(at + 8, at + 24));
        format.writeUInt16LE(1);
      }
      if (kind === "data" && format && size) {
        const wave = bytes.subarray(at + 8 - 44, at + 8 + size);

        wave.write("RIFF", 0);
        wave.writeUInt32LE(size + 36, 4);
        wave.write("WAVEfmt ", 8);
        wave.writeUInt32LE(16, 16);
        format.copy(wave, 20);
        return wave;
      }
      at += 8 + size + (size % 2);
    }
    throw new Error("会议录音解码失败");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function archiveRecording(
  chunks: MeetingAudioChunkRef[],
  checked: (path: string) => Promise<string>,
) {
  const archived: MeetingAudioChunkRef[] = [];
  try {
    for (const track of ["me", "remote"] as const) {
      const parts = chunks.filter((chunk) => chunk.track === track);
      // Keep each upload below 30 seconds even after archiving the 5 s capture frames.
      for (let i = 0; i < parts.length; i += 5) {
        const group = parts.slice(i, i + 5);
        const first = group[0];
        const base = dirname(await checked(first.path));
        const temp = await mkdtemp(join(base, ".encode-"));
        try {
          const wav = join(temp, "recording.wav");
          const m4a = join(temp, "recording.m4a");
          const local = group.map((chunk) => ({
            ...chunk,
            startMs: chunk.startMs - first.startMs,
          }));
          const wave = await mixRecording(local, async (path) => readFile(await checked(path)));
          await writeFile(wav, wave, { mode: 0o600 });
          await convert("/usr/bin/afconvert", ["-f", "m4af", "-d", "alac", wav, m4a], options);
          const path = join(dirname(first.path), track + "-" + first.seq + ".m4a");
          const decoded = await decodeArchive(m4a);
          if (!decoded.subarray(44).equals(wave.subarray(44)))
            throw new Error("会议录音压缩校验失败");
          await rename(m4a, path);
          const last = group[group.length - 1];
          archived.push({
            ...first,
            path,
            durationMs: last.startMs + last.durationMs - first.startMs,
            rms: Math.max(...group.map((chunk) => chunk.rms)),
          });
        } finally {
          await rm(temp, { recursive: true, force: true });
        }
      }
    }
    return archived.toSorted((a, b) => a.startMs - b.startMs);
  } catch (error) {
    await Promise.allSettled(archived.map((chunk) => rm(chunk.path, { force: true })));
    throw error;
  }
}
