export type TranscriptionTiming = "realtime" | "manual";

export type AsrProtocol =
  | "foundry-speech"
  | "openai-multimodal"
  | "openai-audio"
  | "elevenlabs-realtime";

export type AudioTrack = "me" | "remote";

export type AsrProviderConfig = {
  protocol: AsrProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  language?: string;
  keyterms?: string[];
  diarize?: boolean;
};

export type AudioChunkInput = {
  track: AudioTrack;
  seq: number;
  audio: Uint8Array;
  mimeType: string;
  startMs: number;
  durationMs: number;
  rms: number;
};

export type TranscriptSegment = {
  id: string;
  track: AudioTrack;
  speaker: string;
  text: string;
  startMs: number;
  endMs: number;
  isFinal: boolean;
};

export type AsrStreamHandle = {
  send(chunk: AudioChunkInput): Promise<void>;
  commit(): Promise<void>;
  close(): Promise<void>;
};

export type AsrAdapter = {
  readonly protocol: AsrProtocol;
  readonly supportsStreaming: boolean;
  transcribeChunk(
    config: AsrProviderConfig,
    chunk: AudioChunkInput,
    signal?: AbortSignal,
  ): Promise<TranscriptSegment[]>;
  transcribeFull(
    config: AsrProviderConfig,
    tracks: readonly AudioChunkInput[],
    signal?: AbortSignal,
  ): Promise<TranscriptSegment[]>;
  openStream?(
    config: AsrProviderConfig,
    callbacks: {
      onSegment(segment: TranscriptSegment): void;
      onCommitted?(chunk: AudioChunkInput): void;
      onError(error: Error): void;
    },
  ): Promise<AsrStreamHandle>;
};

export type TranscriptionSession = {
  pushChunk(chunk: AudioChunkInput): Promise<void>;
  finish(): Promise<TranscriptSegment[]>;
  abort(): Promise<void>;
};
