import type { AudioTrack, TranscriptSegment, TranscriptionTiming } from "../transcription/types";

export type MeetingStatus =
  | "idle"
  | "detected"
  | "recording"
  | "paused"
  | "recorded"
  | "transcribing"
  | "finalizing"
  | "ready"
  | "failed";

export type MeetingActionItem = {
  id: string;
  text: string;
  owner?: string;
  convertedTodoId?: string;
};

export type MeetingNotes = {
  title: string;
  summary: string;
  decisions: string[];
  actionItems: MeetingActionItem[];
  generatedAt: number;
  provider?: string;
};

export type MeetingAudioChunkRef = {
  track: AudioTrack;
  seq: number;
  path: string;
  startMs: number;
  durationMs: number;
  rms: number;
  transcribed?: boolean;
};

export type MeetingRecord = {
  id: string;
  app?: string;
  status: MeetingStatus;
  timing: TranscriptionTiming;
  transcriptionTarget?: string;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  degradedReason?: string;
  audioChunks: MeetingAudioChunkRef[];
  audioDeleted?: boolean;
  audioSavedAt?: number;
  pendingRemoval?: string[];
  transcript: TranscriptSegment[];
  notes?: MeetingNotes;
  projectId?: string;
  error?: string;
};

export type MeetingRuntimeEvent =
  | { event: "recording_started"; sessionId: string }
  | { event: "error"; message: string }
  | { event: "meeting_detected"; app: string; pid: number; title?: string }
  | { event: "meeting_ended"; app: string; pid: number }
  | {
      event: "audio_chunk";
      sessionId: string;
      track: AudioTrack;
      seq: number;
      path: string;
      durationMs: number;
      rms: number;
    }
  | { event: "level"; sessionId: string; me: number; remote: number }
  | { event: "degraded"; sessionId: string; reason: string }
  | { event: "silence_timeout"; sessionId: string; silenceMs: number }
  | { event: "recording_stopped"; sessionId: string; chunks: number };
