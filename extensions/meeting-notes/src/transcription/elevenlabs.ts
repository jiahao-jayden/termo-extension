import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { Type } from "typebox";
import { Check } from "typebox/value";
import type {
  AsrAdapter,
  AsrProviderConfig,
  AsrStreamHandle,
  AudioChunkInput,
  AudioTrack,
} from "./types";

export type WebSocketLike = {
  send(data: string): void;
  close(): void;
  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: unknown) => void,
  ): void;
};
export type WebSocketFactory = (url: string, headers: Record<string, string>) => WebSocketLike;

const message = Type.Object({
  message_type: Type.String(),
  text: Type.Optional(Type.String()),
  speaker_id: Type.Optional(Type.String()),
});

type Callbacks = Parameters<NonNullable<AsrAdapter["openStream"]>>[1];

function connect(config: AsrProviderConfig, callbacks: Callbacks, factory: WebSocketFactory) {
  const url = new URL(config.baseUrl);
  if (url.protocol === "https:") url.protocol = "wss:";
  if (url.protocol === "http:") url.protocol = "ws:";
  url.searchParams.set("model_id", config.model);
  url.searchParams.set("audio_format", "pcm_16000");
  url.searchParams.set("commit_strategy", "manual");
  const socket = factory(url.href, { "xi-api-key": config.apiKey });
  let closed = false;
  let pending: AudioChunkInput | undefined;
  let ack: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  let failure: Error | undefined;
  const opened = Promise.withResolvers<void>();
  const timeout = setTimeout(() => fail("实时转写连接超时"), 10000);
  let commitTimer: ReturnType<typeof setTimeout> | undefined;

  function close() {
    closed = true;
    clearTimeout(timeout);
    clearTimeout(commitTimer);
    opened.reject(new Error("转写连接已关闭"));
    ack?.resolve();
    socket.close();
  }
  function fail(reason: string) {
    if (closed) return;
    const error = new Error(reason);
    opened.reject(error);
    if (pending) {
      failure = error;
      callbacks.onError(error);
    }
    close();
  }
  socket.addEventListener("open", () => {
    clearTimeout(timeout);
    opened.resolve();
  });
  socket.addEventListener("error", () => fail("实时转写连接失败"));
  socket.addEventListener("close", () => fail("实时转写连接意外关闭"));
  socket.addEventListener("message", (event) => {
    if (closed) return;
    let raw: unknown = event;
    if (event && typeof event === "object" && "data" in event) raw = event.data;
    if (typeof raw !== "string") return fail("实时转写事件格式无效");
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return fail("实时转写事件格式无效");
    }
    if (!Check(message, value)) return fail("实时转写事件格式无效");
    const kind = value.message_type;
    if (kind.includes("error") || kind === "quota_exceeded" || kind === "rate_limited")
      return fail("实时转写服务拒绝了请求");
    const final = kind === "committed_transcript";
    if (!pending || (!final && kind !== "partial_transcript")) return;
    const text = value.text?.trim();
    if (text)
      callbacks.onSegment({
        id: randomUUID(),
        track: pending.track,
        speaker: pending.track === "me" ? "我" : (value.speaker_id ?? "对方"),
        text,
        startMs: pending.startMs,
        endMs: pending.startMs + pending.durationMs,
        isFinal: final,
      });
    if (final) {
      clearTimeout(commitTimer);
      callbacks.onCommitted?.(pending);
      pending = undefined;
      ack?.resolve();
    }
  });
  async function commit() {
    await ack?.promise;
    if (failure) throw failure;
  }
  return {
    close,
    commit,
    async send(chunk: AudioChunkInput) {
      await opened.promise;
      await commit();
      if (closed) throw new Error("转写连接已关闭");
      const pcm = Buffer.from(
        chunk.audio.buffer,
        chunk.audio.byteOffset,
        chunk.audio.byteLength,
      ).subarray(44);
      if (!pcm.length || pcm.length % 2) throw new Error("转写音频格式无效");
      pending = chunk;
      ack = Promise.withResolvers<void>();
      commitTimer = setTimeout(() => fail("实时转写结果超时"), 15000);
      // Send 250 ms PCM frames. Each meeting chunk gets one final acknowledgement.
      for (let i = 0; i < pcm.length; i += 8000) {
        socket.send(
          JSON.stringify({
            message_type: "input_audio_chunk",
            audio_base_64: pcm.subarray(i, i + 8000).toString("base64"),
            sample_rate: 16000,
            commit: i + 8000 >= pcm.length,
          }),
        );
      }
    },
  };
}

export function openElevenLabsStream(
  config: AsrProviderConfig,
  callbacks: Callbacks,
  factory: WebSocketFactory = (url, headers) =>
    new WebSocket(url, { headers, followRedirects: false }),
): AsrStreamHandle {
  const tracks = new Map<AudioTrack, ReturnType<typeof connect>>();
  return {
    async send(chunk) {
      let track = tracks.get(chunk.track);
      if (!track) {
        track = connect(config, callbacks, factory);
        tracks.set(chunk.track, track);
      }
      await track.send(chunk);
    },
    async commit() {
      await Promise.all([...tracks.values()].map((track) => track.commit()));
    },
    async close() {
      for (const track of tracks.values()) track.close();
      tracks.clear();
    },
  };
}
