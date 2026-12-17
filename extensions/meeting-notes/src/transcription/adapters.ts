import { openElevenLabsStream, type WebSocketFactory } from "./elevenlabs";
import { Type, type TSchema } from "typebox";
import { Check } from "typebox/value";
import { randomUUID } from "node:crypto";
import type {
  AsrAdapter,
  AsrProtocol,
  AsrProviderConfig,
  AudioChunkInput,
  AudioTrack,
  TranscriptSegment,
} from "./types";

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

const text = Type.Optional(Type.String());
const speaker = Type.Optional(Type.Union([Type.Number(), Type.String(), Type.Null()]));
const time = Type.Optional(Type.Number({ minimum: 0 }));
const phrase = Type.Object({ text, speaker, offsetMilliseconds: time, durationMilliseconds: time });
const segment = Type.Object({ text, speaker, start: time, end: time });
const dialogue = Type.Array(Type.Object({ text, speaker, start_ms: time, end_ms: time }));
const foundry = Type.Object({
  phrases: Type.Optional(Type.Array(phrase)),
  combinedPhrases: Type.Optional(Type.Array(Type.Object({ text }))),
});
const multimodal = Type.Object({
  choices: Type.Array(Type.Object({ message: Type.Object({ content: Type.String() }) })),
});
const openai = Type.Object({ text, segments: Type.Optional(Type.Array(segment)) });
const eleven = Type.Object({
  text,
  words: Type.Optional(Type.Array(Type.Object({ speaker_id: text }))),
});

async function decode<T extends TSchema>(schema: T, response: Response) {
  const value: unknown = await response.json().catch(() => null);
  if (!Check(schema, value)) throw new Error("转写服务响应格式无效");
  return value;
}

function trimSlash(url: string) {
  return url.replace(/\/+$/, "");
}

function defaultSpeaker(track: AudioTrack, rawSpeaker?: string | number | null): string {
  if (track === "me") return "我";
  if (rawSpeaker === undefined || rawSpeaker === null || rawSpeaker === "") return "对方";
  return typeof rawSpeaker === "number" ? `参会人 ${rawSpeaker}` : String(rawSpeaker);
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function audioFormatFromMime(mimeType: string): string {
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("mp3") || mimeType.includes("mpeg")) return "mp3";
  if (mimeType.includes("ogg") || mimeType.includes("opus")) return "ogg";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  return "wav";
}

function fileBlob(audio: Uint8Array, mimeType: string) {
  const copy = new Uint8Array(audio.byteLength);
  copy.set(audio);
  return new Blob([copy], { type: mimeType });
}

export function createFoundrySpeechAdapter(fetchFn: FetchLike = fetch): AsrAdapter {
  async function transcribeOne(
    config: AsrProviderConfig,
    chunk: AudioChunkInput,
    signal?: AbortSignal,
  ): Promise<TranscriptSegment[]> {
    const endpoint = `${trimSlash(config.baseUrl)}/speechtotext/transcriptions:transcribe?api-version=2025-10-15`;
    const form = new FormData();
    form.append("audio", fileBlob(chunk.audio, chunk.mimeType), `chunk-${chunk.seq}.wav`);
    form.append(
      "definition",
      JSON.stringify({
        model: config.model,
        locales: config.language ? [config.language] : ["zh-CN", "en-US"],
        diarization: { enabled: config.diarize ?? true },
        ...(config.keyterms?.length ? { phraseList: { phrases: config.keyterms } } : {}),
      }),
    );

    const response = await fetchFn(endpoint, {
      method: "POST",
      redirect: "error",
      headers: { "Ocp-Apim-Subscription-Key": config.apiKey },
      body: form,
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Foundry Speech 请求失败 (${response.status})`);
    }
    const payload = await decode(foundry, response);
    if (payload.phrases?.length) {
      return payload.phrases
        .filter((phrase) => phrase.text?.trim())
        .map((phrase) => ({
          id: randomUUID(),
          track: chunk.track,
          speaker: defaultSpeaker(chunk.track, phrase.speaker),
          text: phrase.text!.trim(),
          startMs: chunk.startMs + (phrase.offsetMilliseconds ?? 0),
          endMs:
            chunk.startMs +
            (phrase.offsetMilliseconds ?? 0) +
            (phrase.durationMilliseconds ?? chunk.durationMs),
          isFinal: true,
        }));
    }

    const combined = payload.combinedPhrases
      ?.map((p) => p.text?.trim())
      .filter(Boolean)
      .join(" ");
    if (!combined) return [];
    return [
      {
        id: randomUUID(),
        track: chunk.track,
        speaker: defaultSpeaker(chunk.track),
        text: combined,
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        isFinal: true,
      },
    ];
  }

  return {
    protocol: "foundry-speech",
    supportsStreaming: false,
    transcribeChunk: transcribeOne,
    async transcribeFull(config, tracks, signal) {
      const results: TranscriptSegment[] = [];
      for (const track of tracks) {
        results.push(...(await transcribeOne(config, track, signal)));
      }
      return results;
    },
  };
}

export function createOpenAiMultimodalAdapter(fetchFn: FetchLike = fetch): AsrAdapter {
  async function transcribeOne(
    config: AsrProviderConfig,
    chunk: AudioChunkInput,
    signal?: AbortSignal,
  ): Promise<TranscriptSegment[]> {
    const endpoint = `${trimSlash(config.baseUrl)}/chat/completions`;
    const hotwordNote = config.keyterms?.length
      ? ` Custom terminology / hotwords: ${config.keyterms.join(", ")}.`
      : "";
    const instruction =
      `Transcribe the audio faithfully in its original language(s).${hotwordNote} ` +
      `Return JSON array [{"speaker": string, "start_ms": number, "end_ms": number, "text": string}] if multiple speakers are present, or plain text.`;

    const response = await fetchFn(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: instruction },
              {
                type: "input_audio",
                input_audio: {
                  data: toBase64(chunk.audio),
                  format: audioFormatFromMime(chunk.mimeType),
                },
              },
            ],
          },
        ],
      }),
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`OpenAI Multimodal 请求失败 (${response.status})`);
    }
    const payload = await decode(multimodal, response);
    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) return [];

    // Try structured JSON array first (e.g. VibeVoice-ASR diarized output)
    const stripped = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    if (stripped.startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(stripped);
        if (Check(dialogue, parsed)) {
          return parsed
            .filter((item) => item.text?.trim())
            .map((item) => ({
              id: randomUUID(),
              track: chunk.track,
              speaker: defaultSpeaker(chunk.track, item.speaker),
              text: item.text!.trim(),
              startMs: chunk.startMs + (item.start_ms ?? 0),
              endMs: chunk.startMs + (item.end_ms ?? chunk.durationMs),
              isFinal: true,
            }));
        }
      } catch {
        // Fall through to plain text segment
      }
    }

    return [
      {
        id: randomUUID(),
        track: chunk.track,
        speaker: defaultSpeaker(chunk.track),
        text: content,
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        isFinal: true,
      },
    ];
  }

  return {
    protocol: "openai-multimodal",
    supportsStreaming: false,
    transcribeChunk: transcribeOne,
    async transcribeFull(config, tracks, signal) {
      const results: TranscriptSegment[] = [];
      for (const track of tracks) {
        results.push(...(await transcribeOne(config, track, signal)));
      }
      return results;
    },
  };
}

export function createOpenAiAudioAdapter(fetchFn: FetchLike = fetch): AsrAdapter {
  async function transcribeOne(
    config: AsrProviderConfig,
    chunk: AudioChunkInput,
    signal?: AbortSignal,
  ): Promise<TranscriptSegment[]> {
    const endpoint = `${trimSlash(config.baseUrl)}/audio/transcriptions`;
    const form = new FormData();
    const ext = audioFormatFromMime(chunk.mimeType);
    form.append("file", fileBlob(chunk.audio, chunk.mimeType), `chunk-${chunk.seq}.${ext}`);
    form.append("model", config.model);
    if (config.language) form.append("language", config.language);
    if (config.keyterms?.length) form.append("prompt", config.keyterms.join(", "));
    form.append("response_format", config.diarize ? "diarized_json" : "verbose_json");

    const response = await fetchFn(endpoint, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${config.apiKey}` },
      body: form,
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`OpenAI Audio 请求失败 (${response.status})`);
    }
    const payload = await decode(openai, response);
    if (payload.segments?.length) {
      return payload.segments
        .filter((seg) => seg.text?.trim())
        .map((seg) => ({
          id: randomUUID(),
          track: chunk.track,
          speaker: defaultSpeaker(chunk.track, seg.speaker),
          text: seg.text!.trim(),
          startMs: chunk.startMs + Math.round((seg.start ?? 0) * 1000),
          endMs: chunk.startMs + Math.round((seg.end ?? chunk.durationMs / 1000) * 1000),
          isFinal: true,
        }));
    }

    const text = payload.text?.trim();
    if (!text) return [];
    return [
      {
        id: randomUUID(),
        track: chunk.track,
        speaker: defaultSpeaker(chunk.track),
        text,
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        isFinal: true,
      },
    ];
  }

  return {
    protocol: "openai-audio",
    supportsStreaming: false,
    transcribeChunk: transcribeOne,
    async transcribeFull(config, tracks, signal) {
      const results: TranscriptSegment[] = [];
      for (const track of tracks) {
        results.push(...(await transcribeOne(config, track, signal)));
      }
      return results;
    },
  };
}

export function createElevenLabsRealtimeAdapter(
  options: { fetchFn?: FetchLike; wsFactory?: WebSocketFactory } = {},
): AsrAdapter {
  const fetchFn = options.fetchFn ?? fetch;

  async function transcribeHttp(
    config: AsrProviderConfig,
    chunk: AudioChunkInput,
    signal?: AbortSignal,
  ): Promise<TranscriptSegment[]> {
    const httpBase = trimSlash(config.baseUrl)
      .replace(/^wss:/, "https:")
      .replace(/^ws:/, "http:")
      .replace(/\/realtime$/, "");
    const form = new FormData();
    form.append("file", fileBlob(chunk.audio, chunk.mimeType), `chunk-${chunk.seq}.wav`);
    form.append(
      "model_id",
      ["scribe_v3_live", "scribe_v2_realtime"].includes(config.model) ? "scribe_v2" : config.model,
    );
    if (config.diarize ?? true) form.append("diarize", "true");

    const response = await fetchFn(httpBase, {
      method: "POST",
      redirect: "error",
      headers: { "xi-api-key": config.apiKey },
      body: form,
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`ElevenLabs 请求失败 (${response.status})`);
    }
    const payload = await decode(eleven, response);
    const text = payload.text?.trim();
    if (!text) return [];
    const speaker = payload.words?.find((w) => w.speaker_id)?.speaker_id;
    return [
      {
        id: randomUUID(),
        track: chunk.track,
        speaker: defaultSpeaker(chunk.track, speaker),
        text,
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        isFinal: true,
      },
    ];
  }

  return {
    protocol: "elevenlabs-realtime",
    supportsStreaming: true,
    transcribeChunk: transcribeHttp,
    async transcribeFull(config, tracks, signal) {
      const results: TranscriptSegment[] = [];
      for (const track of tracks) {
        results.push(...(await transcribeHttp(config, track, signal)));
      }
      return results;
    },
    async openStream(config, callbacks) {
      return openElevenLabsStream(config, callbacks, options.wsFactory);
    },
  };
}

export function createAsrAdapter(
  protocol: AsrProtocol,
  deps: { fetchFn?: FetchLike; wsFactory?: WebSocketFactory } = {},
): AsrAdapter {
  switch (protocol) {
    case "foundry-speech":
      return createFoundrySpeechAdapter(deps.fetchFn);
    case "openai-multimodal":
      return createOpenAiMultimodalAdapter(deps.fetchFn);
    case "openai-audio":
      return createOpenAiAudioAdapter(deps.fetchFn);
    case "elevenlabs-realtime":
      return createElevenLabsRealtimeAdapter(deps);
  }
}
