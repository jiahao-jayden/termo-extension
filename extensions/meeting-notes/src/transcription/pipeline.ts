import type { WebSocketFactory } from "./elevenlabs";
import { createAsrAdapter, type FetchLike } from "./adapters";
import type {
  AsrAdapter,
  AsrProviderConfig,
  AsrStreamHandle,
  AudioChunkInput,
  TranscriptSegment,
  TranscriptionSession,
} from "./types";

const DEFAULT_VAD_RMS_THRESHOLD = 0.01;
const DEFAULT_MAX_RETRIES = 2;

async function withRetry<T>(
  operation: () => Promise<T>,
  maxRetries: number,
  signal?: AbortSignal,
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (signal?.aborted || attempt >= maxRetries) throw error;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
}

export function sortAndDedupeSegments(segments: readonly TranscriptSegment[]): TranscriptSegment[] {
  return [...segments]
    .filter((seg) => seg.isFinal && seg.text.trim().length > 0)
    .toSorted((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

export async function openTranscription(
  config: AsrProviderConfig,
  options: {
    onSegment(segment: TranscriptSegment): void;
    onCommitted?(chunk: AudioChunkInput): void;
    onError(error: Error): void;
    adapter?: AsrAdapter;
    fetchFn?: FetchLike;
    wsFactory?: WebSocketFactory;
    vadRmsThreshold?: number;
    maxRetries?: number;
  },
): Promise<TranscriptionSession> {
  const adapter =
    options.adapter ??
    createAsrAdapter(config.protocol, {
      fetchFn: options.fetchFn,
      wsFactory: options.wsFactory,
    });
  const vadThreshold = options.vadRmsThreshold ?? DEFAULT_VAD_RMS_THRESHOLD;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const controller = new AbortController();
  const committed: TranscriptSegment[] = [];
  const inFlight = new Set<Promise<void>>();
  let failure: Error | undefined;

  let stream: AsrStreamHandle | undefined;
  if (adapter.supportsStreaming && adapter.openStream) {
    try {
      stream = await adapter.openStream(config, {
        onCommitted: options.onCommitted,
        onSegment(segment) {
          if (segment.isFinal) committed.push(segment);
          options.onSegment(segment);
        },
        onError(error) {
          failure ??= error;
          options.onError(error);
        },
      });
    } catch (error) {
      // Automatically degrade to chunked HTTP transcription if realtime WS cannot connect
      options.onError(error instanceof Error ? error : new Error(String(error)));
      stream = undefined;
    }
  }

  return {
    async pushChunk(chunk: AudioChunkInput) {
      if (controller.signal.aborted) return;
      if (chunk.rms < vadThreshold) {
        options.onCommitted?.(chunk);
        return;
      }

      if (stream) {
        try {
          await stream.send(chunk);
          return;
        } catch (error) {
          options.onError(error instanceof Error ? error : new Error(String(error)));
          await stream.commit().catch((cause: Error) => {
            failure ??= cause;
          });
          await stream.close().catch(() => {});
          stream = undefined;
        }
      }

      const task = withRetry(
        () => adapter.transcribeChunk(config, chunk, controller.signal),
        maxRetries,
        controller.signal,
      )
        .then((segments) => {
          if (controller.signal.aborted) return;
          for (const segment of segments) {
            if (segment.isFinal) committed.push(segment);
            options.onSegment(segment);
          }
          options.onCommitted?.(chunk);
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            failure ??= error instanceof Error ? error : new Error(String(error));
            options.onError(failure);
          }
        })
        .finally(() => inFlight.delete(task));
      inFlight.add(task);
    },

    async finish() {
      if (stream) {
        try {
          await stream.commit();
        } finally {
          await stream.close();
          stream = undefined;
        }
      }
      await Promise.all(inFlight);
      if (failure) throw failure;
      return sortAndDedupeSegments(committed);
    },

    async abort() {
      controller.abort();
      if (stream) {
        await stream.close().catch(() => {});
        stream = undefined;
      }
    },
  };
}

export async function transcribeRecording(
  config: AsrProviderConfig,
  tracks: readonly AudioChunkInput[],
  options: {
    adapter?: AsrAdapter;
    fetchFn?: FetchLike;
    wsFactory?: WebSocketFactory;
    maxRetries?: number;
    signal?: AbortSignal;
  } = {},
): Promise<TranscriptSegment[]> {
  const adapter =
    options.adapter ??
    createAsrAdapter(config.protocol, {
      fetchFn: options.fetchFn,
      wsFactory: options.wsFactory,
    });
  const segments = await withRetry(
    () => adapter.transcribeFull(config, tracks, options.signal),
    options.maxRetries ?? DEFAULT_MAX_RETRIES,
    options.signal,
  );
  return sortAndDedupeSegments(segments);
}
