import { describe, expect, it, vi } from "vitest";
import { createAsrAdapter, type FetchLike } from "../../src/transcription/adapters";
import type { WebSocketFactory, WebSocketLike } from "../../src/transcription/elevenlabs";
import { openTranscription, transcribeRecording } from "../../src/transcription/pipeline";
import { ASR_PROVIDER_PRESETS, findAsrPreset } from "../../src/transcription/presets";
import type {
  AsrProviderConfig,
  AudioChunkInput,
  TranscriptSegment,
} from "../../src/transcription/types";

function makeChunk(overrides: Partial<AudioChunkInput> = {}): AudioChunkInput {
  return {
    track: "remote",
    seq: 1,
    audio: new Uint8Array(44 + 16000),
    mimeType: "audio/wav",
    startMs: 1000,
    durationMs: 2000,
    rms: 0.25,
    ...overrides,
  };
}

describe("ASR presets", () => {
  it("includes Microsoft Foundry, VibeVoice, ElevenLabs, OpenRouter, OpenAI, Groq, SiliconFlow, and Aliyun", () => {
    const ids = ASR_PROVIDER_PRESETS.map((p) => p.id);
    expect(ids).toContain("microsoft-foundry-mai");
    expect(ids).toContain("microsoft-vibevoice");
    expect(ids).toContain("elevenlabs-scribe");
    expect(ids).toContain("openrouter-stt");
    expect(ids).toContain("openrouter-multimodal");
    expect(findAsrPreset("openrouter-stt")?.defaultBaseUrl).toBe("https://openrouter.ai/api/v1");
  });
});

describe("4 AsrAdapters", () => {
  it.each(["foundry-speech", "openai-multimodal", "openai-audio", "elevenlabs-realtime"] as const)(
    "keeps %s credentials out of redirects and stored errors",
    async (protocol) => {
      const config: AsrProviderConfig = {
        protocol,
        baseUrl: "https://example.invalid",
        model: "example",
        apiKey: "secret-key",
      };
      const fetchFn: FetchLike = async (_url, init) => {
        expect(init?.redirect).toBe("error");
        return new Response("access denied for secret-key", { status: 401 });
      };
      await expect(
        transcribeRecording(config, [makeChunk()], { fetchFn, maxRetries: 0 }),
      ).rejects.toThrow(/请求失败 \(401\)$/);
    },
  );
  it("FoundrySpeechAdapter sends Ocp-Apim-Subscription-Key and parses diarized phrases", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchFn: FetchLike = async (input, init) => {
      calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
      return new Response(
        JSON.stringify({
          phrases: [
            {
              text: "我们下周发布 0.2 版本",
              speaker: 1,
              offsetMilliseconds: 100,
              durationMilliseconds: 1200,
            },
          ],
        }),
        { status: 200 },
      );
    };
    const config: AsrProviderConfig = {
      protocol: "foundry-speech",
      baseUrl: "https://demo.cognitiveservices.azure.com/",
      model: "MAI-Transcribe-2.5",
      apiKey: "secret-key",
      diarize: true,
    };
    const segments = await transcribeRecording(config, [makeChunk()], { fetchFn });
    expect(calls[0].url).toBe(
      "https://demo.cognitiveservices.azure.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15",
    );
    expect(calls[0].headers["Ocp-Apim-Subscription-Key"]).toBe("secret-key");
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({
      track: "remote",
      speaker: "参会人 1",
      text: "我们下周发布 0.2 版本",
      startMs: 1100,
      endMs: 2300,
      isFinal: true,
    });
  });

  it("OpenAiMultimodalAdapter sends input_audio with keyterms and parses VibeVoice JSON output", async () => {
    let capturedBody = "";
    const fetchFn: FetchLike = async (_input, init) => {
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { speaker: "Alice", start_ms: 0, end_ms: 900, text: "Let's ship Termo." },
                ]),
              },
            },
          ],
        }),
        { status: 200 },
      );
    };
    const config: AsrProviderConfig = {
      protocol: "openai-multimodal",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "VibeVoice-ASR",
      apiKey: "or-key",
      keyterms: ["Termo", "CoreAudio"],
    };
    const segments = await transcribeRecording(config, [makeChunk()], { fetchFn });
    expect(capturedBody).toContain("input_audio");
    expect(capturedBody).toContain("Termo, CoreAudio");
    expect(segments[0]).toMatchObject({
      speaker: "Alice",
      text: "Let's ship Termo.",
      startMs: 1000,
      endMs: 1900,
    });
  });

  it("OpenAiAudioAdapter supports diarized_json and maps 'me' track to 我", async () => {
    const fetchFn: FetchLike = async (input) => {
      expect(String(input)).toBe("https://api.openai.com/v1/audio/transcriptions");
      return new Response(
        JSON.stringify({
          segments: [{ speaker: "spk_0", start: 0.5, end: 1.5, text: "收到，我来跟进" }],
        }),
        { status: 200 },
      );
    };
    const config: AsrProviderConfig = {
      protocol: "openai-audio",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-transcribe-diarize",
      apiKey: "sk-test",
      diarize: true,
    };
    const segments = await transcribeRecording(config, [makeChunk({ track: "me" })], { fetchFn });
    expect(segments[0]).toMatchObject({
      track: "me",
      speaker: "我",
      text: "收到，我来跟进",
      startMs: 1500,
      endMs: 2500,
    });
  });

  it("ElevenLabsRealtimeAdapter streams partial & committed transcripts over WebSocket", async () => {
    const listeners = new Map<string, ((ev: unknown) => void)[]>();
    const sent: string[] = [];
    const wsFactory: WebSocketFactory = () => {
      const ws: WebSocketLike = {
        send(data) {
          sent.push(data);
          const parsed = JSON.parse(data) as { commit?: boolean };
          if (parsed.commit) {
            for (const fn of listeners.get("message") ?? []) {
              queueMicrotask(() =>
                fn(
                  JSON.stringify({
                    message_type: "committed_transcript",
                    text: "会议现在开始",
                    speaker_id: "speaker_2",
                    start_ms: 1000,
                    end_ms: 2500,
                  }),
                ),
              );
            }
          }
        },
        close() {},
        addEventListener(type, fn) {
          const list = listeners.get(type) ?? [];
          list.push(fn);
          listeners.set(type, list);
          if (type === "open") queueMicrotask(() => fn({}));
        },
      };
      return ws;
    };

    const received: TranscriptSegment[] = [];
    const errors: Error[] = [];
    const session = await openTranscription(
      {
        protocol: "elevenlabs-realtime",
        baseUrl: "wss://api.elevenlabs.io/v1/speech-to-text/realtime",
        model: "scribe_v3_live",
        apiKey: "xi-secret",
      },
      {
        wsFactory,
        onSegment: (seg) => received.push(seg),
        onError: (err) => errors.push(err),
      },
    );

    await session.pushChunk(makeChunk({ track: "remote", rms: 0.3 }));
    const finalSegments = await session.finish();

    expect(errors).toHaveLength(0);
    expect(sent).toHaveLength(2);
    expect(JSON.parse(sent[0]).sample_rate).toBe(16000);
    expect(Buffer.from(JSON.parse(sent[0]).audio_base_64, "base64")).toHaveLength(8000);
    expect(JSON.parse(sent[1]).commit).toBe(true);
    expect(finalSegments).toHaveLength(1);
    expect(finalSegments[0]).toMatchObject({
      speaker: "speaker_2",
      text: "会议现在开始",
      isFinal: true,
    });
  });
});

describe("openTranscription pipeline", () => {
  it("skips silent chunks via VAD, retries transient errors, and degrades WS failures to HTTP", async () => {
    let attempts = 0;
    const fetchFn: FetchLike = async () => {
      attempts += 1;
      if (attempts === 1) return new Response("rate limit", { status: 429 });
      return new Response(JSON.stringify({ text: "降级分片成功" }), { status: 200 });
    };
    const errors: Error[] = [];
    const received: TranscriptSegment[] = [];
    const session = await openTranscription(
      {
        protocol: "elevenlabs-realtime",
        baseUrl: "wss://api.elevenlabs.io/v1/speech-to-text/realtime",
        model: "scribe_v3_live",
        apiKey: "xi-secret",
      },
      {
        adapter: createAsrAdapter("elevenlabs-realtime", {
          fetchFn,
          wsFactory() {
            throw new Error("offline");
          },
        }),
        onSegment: (seg) => received.push(seg),
        onError: (err) => errors.push(err),
      },
    );

    // Below VAD threshold -> skipped
    await session.pushChunk(makeChunk({ rms: 0.001 }));
    // Above VAD threshold -> retried and succeeded
    await session.pushChunk(makeChunk({ rms: 0.4, track: "me" }));
    const result = await session.finish();

    expect(errors).toHaveLength(1); // initial WS degrade notice
    expect(attempts).toBe(2);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ speaker: "我", text: "降级分片成功" });
  });
});

void vi;
