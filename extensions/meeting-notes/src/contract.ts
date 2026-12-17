import { Type, defineContract, type Static } from "@termo/extension/contract";

export const AudioTrackSchema = Type.Union([Type.Literal("me"), Type.Literal("remote")]);

export const TranscriptionTimingSchema = Type.Union([
  Type.Literal("realtime"),
  Type.Literal("manual"),
]);

export const AsrProtocolSchema = Type.Union([
  Type.Literal("foundry-speech"),
  Type.Literal("openai-multimodal"),
  Type.Literal("openai-audio"),
  Type.Literal("elevenlabs-realtime"),
]);

export const MeetingStatusSchema = Type.Union([
  Type.Literal("idle"),
  Type.Literal("detected"),
  Type.Literal("recording"),
  Type.Literal("paused"),
  Type.Literal("recorded"),
  Type.Literal("transcribing"),
  Type.Literal("finalizing"),
  Type.Literal("ready"),
  Type.Literal("failed"),
]);

export const TranscriptSegmentSchema = Type.Object({
  id: Type.String(),
  track: AudioTrackSchema,
  speaker: Type.String(),
  text: Type.String(),
  startMs: Type.Number(),
  endMs: Type.Number(),
  isFinal: Type.Boolean(),
});

export const FloatingPanelSchema = Type.Object({
  mode: Type.Union([
    Type.Literal("detected"),
    Type.Literal("recording"),
    Type.Literal("expanded"),
    Type.Literal("recorded"),
    Type.Literal("processing"),
    Type.Literal("ready"),
    Type.Literal("failed"),
  ]),
  meetingId: Type.Optional(Type.String()),
  app: Type.Optional(Type.String()),
  paused: Type.Optional(Type.Boolean()),
  timing: Type.Optional(TranscriptionTimingSchema),
  durationMs: Type.Optional(Type.Number({ minimum: 0 })),
  levels: Type.Optional(Type.Object({ me: Type.Number(), remote: Type.Number() })),
  degradedReason: Type.Optional(Type.String()),
  silenceCountdownSec: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
  recentSegments: Type.Optional(Type.Array(TranscriptSegmentSchema, { maxItems: 8 })),
  title: Type.Optional(Type.String()),
  error: Type.Optional(Type.String()),
});
export type FloatingPanelViewState = Static<typeof FloatingPanelSchema>;

export const MeetingActionItemSchema = Type.Object({
  id: Type.String(),
  text: Type.String(),
  owner: Type.Optional(Type.String()),
  convertedTodoId: Type.Optional(Type.String()),
});

export const MeetingNotesSchema = Type.Object({
  title: Type.String(),
  summary: Type.String(),
  decisions: Type.Array(Type.String()),
  actionItems: Type.Array(MeetingActionItemSchema),
  generatedAt: Type.Number(),
  provider: Type.Optional(Type.String()),
});

export const MeetingAudioChunkRefSchema = Type.Object({
  track: AudioTrackSchema,
  seq: Type.Number(),
  path: Type.String(),
  startMs: Type.Number(),
  durationMs: Type.Number(),
  rms: Type.Number(),
  transcribed: Type.Optional(Type.Boolean()),
});

export const MeetingRecordSchema = Type.Object({
  id: Type.String(),
  app: Type.Optional(Type.String()),
  status: MeetingStatusSchema,
  timing: TranscriptionTimingSchema,
  transcriptionTarget: Type.Optional(Type.String()),
  startedAt: Type.Number(),
  endedAt: Type.Optional(Type.Number()),
  durationMs: Type.Number(),
  degradedReason: Type.Optional(Type.String()),
  audioChunks: Type.Array(MeetingAudioChunkRefSchema),
  audioDeleted: Type.Optional(Type.Boolean()),
  transcript: Type.Array(TranscriptSegmentSchema),
  notes: Type.Optional(MeetingNotesSchema),
  projectId: Type.Optional(Type.String()),
  error: Type.Optional(Type.String()),
});

export const ActiveStatusSchema = Type.Object({
  meetingId: Type.String(),
  status: MeetingStatusSchema,
  timing: TranscriptionTimingSchema,
  app: Type.Optional(Type.String()),
  startedAt: Type.Number(),
  elapsedMs: Type.Number(),
  levels: Type.Object({ me: Type.Number(), remote: Type.Number() }),
  degradedReason: Type.Optional(Type.String()),
  expanded: Type.Boolean(),
  silenceCountdownSec: Type.Optional(Type.Number()),
});
export type ActiveStatus = Static<typeof ActiveStatusSchema>;

export const ProviderInfoSchema = Type.Object({
  preset: Type.String(),
  origin: Type.Optional(Type.String()),
  protocol: AsrProtocolSchema,
  model: Type.String(),
  timing: TranscriptionTimingSchema,
  configured: Type.Boolean(),
});
export type ProviderInfo = Static<typeof ProviderInfoSchema>;

const AsrConfigOverrideSchema = Type.Object({
  model: Type.Optional(Type.String()),
  language: Type.Optional(Type.String()),
  keyterms: Type.Optional(Type.Array(Type.String())),
  diarize: Type.Optional(Type.Boolean()),
});

export const meetingNotesContract = defineContract({
  start: {
    input: Type.Optional(
      Type.Object({
        app: Type.Optional(Type.String()),
        projectId: Type.Optional(Type.String()),
      }),
    ),
    output: MeetingRecordSchema,
  },
  pause: {
    output: MeetingRecordSchema,
  },
  resume: {
    output: MeetingRecordSchema,
  },
  stop: {
    input: Type.Optional(Type.Object({ meetingId: Type.Optional(Type.String()) })),
    output: MeetingRecordSchema,
  },
  getActiveStatus: {
    output: Type.Union([ActiveStatusSchema, Type.Null()]),
  },
  openMain: {},
  getProviderInfo: {
    output: ProviderInfoSchema,
  },
  getAudioDataUrl: {
    input: Type.Object({ meetingId: Type.String({ minLength: 1 }) }),
    output: Type.Union([Type.String(), Type.Null()]),
  },
  cancel: {
    input: Type.Optional(Type.Object({ confirmed: Type.Optional(Type.Boolean()) })),
    output: Type.Object({
      canceled: Type.Boolean(),
      requiresConfirmation: Type.Optional(Type.Boolean()),
      durationMs: Type.Number(),
    }),
  },
  dismissDetected: {},
  continueRecording: { input: Type.Object({ meetingId: Type.String() }) },
  toggleExpanded: {
    input: Type.Object({ expanded: Type.Boolean() }),
  },
  confirmTranscription: {
    input: Type.Object({
      meetingId: Type.String({ minLength: 1 }),
      overrideConfig: Type.Optional(AsrConfigOverrideSchema),
    }),
    output: MeetingRecordSchema,
  },
  regenerateNotes: {
    input: Type.Object({ meetingId: Type.String({ minLength: 1 }) }),
    output: MeetingRecordSchema,
  },
  listMeetings: {
    input: Type.Optional(
      Type.Object({
        search: Type.Optional(Type.String()),
        projectId: Type.Optional(Type.String()),
      }),
    ),
    output: Type.Array(MeetingRecordSchema),
  },
  getMeeting: {
    input: Type.Object({ meetingId: Type.String({ minLength: 1 }) }),
    output: Type.Union([MeetingRecordSchema, Type.Null()]),
  },
  deleteMeeting: { input: Type.Object({ meetingId: Type.String({ minLength: 1 }) }) },
  deleteAudio: {
    input: Type.Object({ meetingId: Type.String({ minLength: 1 }) }),
    output: MeetingRecordSchema,
  },
  createTodoFromItem: {
    input: Type.Object({
      meetingId: Type.String({ minLength: 1 }),
      itemId: Type.String({ minLength: 1 }),
      projectId: Type.String({ minLength: 1 }),
    }),
    output: MeetingActionItemSchema,
  },
  exportMarkdown: {
    input: Type.Object({ meetingId: Type.String({ minLength: 1 }) }),
    output: Type.String(),
  },
  saveApiKey: {
    input: Type.Object({ apiKey: Type.String(), origin: Type.String() }),
    output: Type.Object({ configured: Type.Boolean() }),
  },
  hasApiKey: {
    output: Type.Object({ configured: Type.Boolean() }),
  },
});
