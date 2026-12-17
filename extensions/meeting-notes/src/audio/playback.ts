import type { MeetingAudioChunkRef } from "../session/types";

const HEADER = 44;
const RATE = 16000;

export async function mixRecording(
  chunks: readonly MeetingAudioChunkRef[],
  read: (path: string) => Promise<Buffer>,
) {
  const samples = chunks.reduce(
    (end, chunk) => Math.max(end, Math.ceil(((chunk.startMs + chunk.durationMs) * RATE) / 1000)),
    0,
  );
  const output = Buffer.alloc(HEADER + samples * 2);
  let end = HEADER;
  for (const chunk of chunks) {
    const data = await read(chunk.path);
    if (
      data.length < HEADER ||
      data.toString("ascii", 0, 4) !== "RIFF" ||
      data.toString("ascii", 8, 12) !== "WAVE" ||
      data.readUInt16LE(20) !== 1 ||
      data.readUInt16LE(22) !== 1 ||
      data.readUInt32LE(24) !== RATE ||
      data.readUInt16LE(34) !== 16 ||
      data.toString("ascii", 36, 40) !== "data" ||
      data.readUInt32LE(40) !== data.length - HEADER ||
      data.length % 2
    )
      throw new Error("录音分片格式无效");
    if (end === HEADER) data.copy(output, 0, 0, HEADER);
    let offset = HEADER + Math.round((chunk.startMs * RATE) / 1000) * 2;
    for (let pos = HEADER; pos < data.length; pos += 2, offset += 2) {
      const sum = output.readInt16LE(offset) + data.readInt16LE(pos);
      output.writeInt16LE(Math.max(-32768, Math.min(32767, sum)), offset);
    }
    end = Math.max(end, offset);
  }
  if (end === HEADER) throw new Error("录音没有音频数据");
  output.writeUInt32LE(end - 8, 4);
  output.writeUInt32LE(end - HEADER, 40);
  return output.subarray(0, end);
}
