import { archiveRecording, decodeArchive } from "./archive";
import type { MeetingAudioChunkRef } from "../session/types";
import { readFile, realpath, rm, rmdir } from "node:fs/promises";
import { join, relative } from "node:path";

export function recordingFiles(root: string) {
  async function checked(path: string) {
    const dir = relative(root, path);
    if (!/^[a-f0-9-]{36}\/(me|remote)-\d+\.(wav|m4a)$/.test(dir))
      throw new Error("录音文件路径无效");
    const resolved = await realpath(path);
    if (resolved !== join(await realpath(root), dir)) throw new Error("录音文件超出会议目录");
    return resolved;
  }
  return {
    outputDir: (id: string) => join(root, id),
    archive:
      process.platform === "darwin"
        ? (chunks: MeetingAudioChunkRef[]) => archiveRecording(chunks, checked)
        : undefined,
    readAudio: async (path: string) => {
      const file = await checked(path);
      return file.endsWith(".m4a") ? decodeArchive(file) : readFile(file);
    },
    removeEmptyDirectory: async (id: string) => {
      if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("录音目录无效");
      await rmdir(join(root, id)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error;
      });
    },
    deleteFile: async (path: string) => {
      const file = await checked(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (!file) return;
      await rm(file, { force: true });
    },
  };
}
