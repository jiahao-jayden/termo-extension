import { once } from "node:events";
import { WebSocketServer } from "ws";
import { expect, it, vi } from "vitest";
import { openTranscription } from "../../src/transcription/pipeline";
import type { TranscriptSegment } from "../../src/transcription/types";

it("streams PCM over separate local sockets and waits for both final replies", async () => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing port");
  const requests: unknown[] = [];
  const replies: (() => void)[] = [];
  const errors = vi.fn();
  const partial: TranscriptSegment[] = [];
  server.on("connection", (socket, request) => {
    requests.push([request.headers["xi-api-key"], request.url?.includes("test-secret")]);
    socket.on("message", (raw) => {
      const frame = JSON.parse(raw.toString());
      const buffer = Buffer.from(frame.audio_base_64, "base64");
      requests.push([buffer.length, buffer.readInt16LE(), frame.sample_rate, frame.commit]);
      socket.send(JSON.stringify({ message_type: "partial_transcript", text: "开始" }));
      replies.push(() =>
        socket.send(
          JSON.stringify({
            message_type: "committed_transcript",
            text: String(buffer.readInt16LE()),
          }),
        ),
      );
    });
  });
  const session = await openTranscription(
    {
      baseUrl: "ws://127.0.0.1:" + address.port + "/v1/speech-to-text/realtime",
      model: "scribe_v3_live",
      apiKey: "test-secret",
      protocol: "elevenlabs-realtime",
    },
    {
      onError: errors,
      onSegment: (seg) => {
        if (!seg.isFinal) partial.push(seg);
      },
      fetchFn: async () => {
        throw new Error("unexpected fallback");
      },
    },
  );
  try {
    for (const track of ["me", "remote"] as const) {
      const audio = Buffer.alloc(44 + 3200);
      audio.writeInt16LE(track === "me" ? 1234 : 5678, 44);
      await session.pushChunk({
        audio,
        track,
        seq: 1,
        rms: 0.4,
        mimeType: "audio/wav",
        startMs: 5000,
        durationMs: 100,
      });
    }
    const result = session.finish();
    await vi.waitFor(() => expect(partial).toHaveLength(2));
    expect(requests).toEqual([
      ["test-secret", false],
      [3200, 1234, 16000, true],
      ["test-secret", false],
      [3200, 5678, 16000, true],
    ]);
    for (const reply of replies.toReversed()) reply();
    expect(await result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: "1234", track: "me", startMs: 5000, endMs: 5100 }),
        expect.objectContaining({ text: "5678", track: "remote", isFinal: true }),
      ]),
    );
    expect(errors).not.toHaveBeenCalled();
  } finally {
    await session.abort();
    for (const client of server.clients) client.terminate();
    server.close();
  }
});
