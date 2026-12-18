import type { Candidate } from "../detection/platforms";
import type { ServerExtensionContext } from "@termo/extension/backend";
import { parseNotesFromAgentOutput, exportMeetingMarkdown } from "../notes/format";
import type { FloatingPanelViewState } from "../contract";
import { createHash, randomUUID } from "node:crypto";
import {
  openTranscription,
  sortAndDedupeSegments,
  transcribeRecording,
} from "../transcription/pipeline";
import type {
  AsrAdapter,
  AsrProviderConfig,
  AudioChunkInput,
  TranscriptionSession,
  TranscriptionTiming,
} from "../transcription/types";
import type {
  MeetingActionItem,
  MeetingAudioChunkRef,
  MeetingRecord,
  MeetingRuntimeEvent,
} from "./types";

const CANCEL_CONFIRM_THRESHOLD_MS = 30_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = "meetings:v1";

export type MeetingSettings = {
  transcriptionTiming: TranscriptionTiming;
  deleteAudioAfterTranscription: boolean;
  audioRetentionDays: number;
  watchedApps: string[];
  contentProtection: boolean;
  summaryPrompt: string;
};

export type MeetingRuntimeAdapter = {
  watch(apps: string[]): Promise<void>;
  startRecording(input: {
    sessionId: string;
    targetPid?: number;
    outputDir: string;
  }): Promise<void>;
  pause(sessionId: string): Promise<void>;
  resume(sessionId: string): Promise<void>;
  stopRecording(sessionId: string): Promise<void>;
  onEvent(handler: (event: MeetingRuntimeEvent) => void): () => void;
};

export type MeetingManagerDeps = {
  tasks?: ServerExtensionContext["tasks"];
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
  };
  settings: () => Promise<MeetingSettings>;
  asrConfig: () => Promise<AsrProviderConfig>;
  asrAdapter?: AsrAdapter;
  runtime: MeetingRuntimeAdapter;
  agent: {
    complete(input: {
      prompt: string;
      system?: string;
    }): Promise<{ text: string; provider: string }>;
  };
  todos: {
    create(input: {
      projectId: string;
      title: string;
      prompt: string;
      idempotencyKey?: string;
    }): Promise<{ id: string }>;
  };
  ui: {
    openFloatingPanel(
      panelId: string,
      options?: {
        mode?: string;
        state?: unknown;
        width?: number;
        height?: number;
        contentProtection?: boolean;
      },
    ): Promise<void>;
    updateFloatingPanel(
      panelId: string,
      patch: {
        mode?: string;
        state?: unknown;
        width?: number;
        height?: number;
        contentProtection?: boolean;
      },
    ): Promise<void>;
    closeFloatingPanel(panelId: string): Promise<void>;
    openPage(pageId: string): Promise<void>;
    setTrayBanner(
      banner: {
        id: string;
        title: string;
        detail?: string | null;
        statusText?: string | null;
        actions: { id: string; label: string; kind?: "primary" | "secondary" | "danger" }[];
      } | null,
    ): Promise<void>;
  };
  files: {
    outputDir(sessionId: string): string;
    readAudio(path: string): Promise<Uint8Array>;
    archive?(chunks: MeetingAudioChunkRef[]): Promise<MeetingAudioChunkRef[]>;
    deleteFile(path: string): Promise<void>;
    removeEmptyDirectory?(id: string): Promise<void>;
  };
  now?: () => number;
  reportError?(error: Error): void;
};

function transcriptionTarget(config: AsrProviderConfig) {
  return createHash("sha256")
    .update(JSON.stringify([config.protocol, config.baseUrl, config.model]))
    .digest("hex");
}

export class MeetingManager {
  private countdown?: {
    timer: ReturnType<typeof setInterval>;
    remaining: number;
    reason: "silence" | "ended";
  };
  private pausedAt?: number;
  private pausedMs = 0;
  private disposed = false;
  private meetings: MeetingRecord[] = [];
  private activeId: string | undefined;
  private endRecordingTask?: () => void;
  private starting = false;
  private activePid?: number;
  private stopping = false;
  private pendingAudio: Promise<void> = Promise.resolve();
  private activeTranscription: TranscriptionSession | undefined;
  private detectedMeeting?: Candidate;
  private dismissedKey: string | undefined;
  private expanded = false;
  private lastLevels: { me: number; remote: number } = { me: 0, remote: 0 };
  private unsubRuntime: (() => void) | undefined;
  private readonly now: () => number;

  constructor(private readonly deps: MeetingManagerDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  async start() {
    this.meetings = (await this.deps.storage.get<MeetingRecord[]>(STORAGE_KEY)) ?? [];
    await this.recover();
    const settings = await this.deps.settings();
    this.unsubRuntime = this.deps.runtime.onEvent((event) => {
      if (event.event === "audio_chunk") {
        this.pendingAudio = this.pendingAudio
          .then(() => this.handleRuntimeEvent(event))
          .catch((error: Error) => {
            const meeting = this.find(event.sessionId);
            meeting.error = error.message;
          });
        return;
      }
      void this.handleRuntimeEvent(event).catch((error: Error) => this.deps.reportError?.(error));
    });
    await this.deps.runtime.watch(settings.watchedApps);
  }

  async dispose() {
    this.disposed = true;
    this.finishRecordingTask();
    this.clearCountdown();
    this.unsubRuntime?.();
    this.unsubRuntime = undefined;
    if (this.activeTranscription) {
      await this.activeTranscription.abort();
      this.activeTranscription = undefined;
    }
  }

  private async persist() {
    await this.deps.storage.set(STORAGE_KEY, this.meetings);
  }

  private find(id: string): MeetingRecord {
    const record = this.meetings.find((m) => m.id === id);
    if (!record) throw new Error(`未找到会议记录 · ${id}`);
    return record;
  }

  getActiveStatus() {
    if (!this.activeId) return null;
    const meeting = this.meetings.find((m) => m.id === this.activeId);
    if (!meeting) return null;
    const elapsedMs = this.elapsed(meeting);
    return {
      meetingId: meeting.id,
      status: meeting.status,
      timing: meeting.timing,
      app: meeting.app,
      startedAt: meeting.startedAt,
      elapsedMs,
      levels: this.lastLevels,
      degradedReason: meeting.degradedReason,
      expanded: this.expanded,
      silenceCountdownSec: this.countdown?.remaining,
    };
  }

  listMeetings(query?: { search?: string; projectId?: string }): MeetingRecord[] {
    const q = query?.search?.trim().toLowerCase();
    return this.meetings
      .filter((m) => !query?.projectId || m.projectId === query.projectId)
      .filter((m) => {
        if (!q) return true;
        const haystack = [
          m.notes?.title ?? "",
          m.notes?.summary ?? "",
          m.app ?? "",
          ...m.transcript.map((seg) => seg.text),
        ]
          .join("\n")
          .toLowerCase();
        return haystack.includes(q);
      })
      .toSorted((a, b) => b.startedAt - a.startedAt);
  }

  getMeeting(id: string): MeetingRecord | undefined {
    return this.meetings.find((m) => m.id === id);
  }

  private async recover() {
    const interrupted = this.meetings.filter((m) =>
      ["recording", "paused", "transcribing", "finalizing"].includes(m.status),
    );
    const notesOnly = new Set(
      interrupted.filter((m) => m.status === "finalizing" && m.transcript.length),
    );
    for (const meeting of interrupted) {
      meeting.endedAt ??= this.now();
      meeting.status = notesOnly.has(meeting) ? "failed" : "recorded";
      if (notesOnly.has(meeting)) meeting.error = "上次纪要生成被中断，请重新生成";
    }
    if (interrupted.length) await this.persist();
    await this.cleanupExpiredAudio().catch((error: Error) => this.deps.reportError?.(error));
    const settings = await this.deps.settings();
    if (settings.transcriptionTiming !== "realtime") return;
    for (const meeting of interrupted) {
      if (meeting.timing !== "realtime" || !meeting.transcriptionTarget) continue;
      if (!notesOnly.has(meeting) && !meeting.audioChunks.length) continue;
      meeting.status = notesOnly.has(meeting) ? "finalizing" : "transcribing";
      const finish = this.deps.tasks?.begin("恢复转写");
      void this.resumeTranscription(meeting)
        .finally(finish)
        .catch((error: Error) => this.deps.reportError?.(error));
    }
  }

  private async resumeTranscription(meeting: MeetingRecord) {
    try {
      if (meeting.status === "transcribing") {
        const config = await this.deps.asrConfig();
        if (transcriptionTarget(config) !== meeting.transcriptionTarget)
          throw new Error("转写服务已变更，请确认后重试");
        for (const chunk of meeting.audioChunks) {
          if (this.disposed) return;
          if (chunk.transcribed) continue;
          if (chunk.rms >= 0.01) {
            const audio = await this.deps.files.readAudio(chunk.path);
            if (this.disposed) return;
            const segments = await transcribeRecording(
              config,
              [{ ...chunk, audio, mimeType: "audio/wav" }],
              { adapter: this.deps.asrAdapter },
            );
            meeting.transcript = sortAndDedupeSegments([...meeting.transcript, ...segments]);
          }
          chunk.transcribed = true;
          await this.persist();
        }
        meeting.status = "finalizing";
        await this.persist();
      }
      if (!this.disposed) await this.finalizeNotes(meeting, true, false);
    } catch (error) {
      meeting.status = "failed";
      meeting.error = error instanceof Error ? error.message : "恢复转写失败，已保留录音";
      await this.persist();
    }
  }

  async cleanupExpiredAudio() {
    const { audioRetentionDays } = await this.deps.settings();
    const cutoff = this.now() - audioRetentionDays * DAY_MS;
    let changed = false;
    for (const meeting of this.meetings) {
      if (meeting.pendingRemoval)
        await this.removeOriginals(meeting).catch((error: Error) => this.deps.reportError?.(error));
      if (meeting.audioDeleted || meeting.audioChunks.length === 0) continue;
      if (meeting.status === "recording" || meeting.status === "paused") continue;
      if ((meeting.audioSavedAt ?? meeting.startedAt) < cutoff) {
        await this.deleteAudioFiles(meeting);
        changed = true;
      }
    }
    if (changed) await this.persist();
  }

  private async removeOriginals(meeting: MeetingRecord) {
    if (!meeting.pendingRemoval) return;
    for (const path of meeting.pendingRemoval) await this.deps.files.deleteFile(path);
    meeting.pendingRemoval = undefined;
    await this.persist();
  }

  private async archiveAudio(meeting: MeetingRecord) {
    if (
      !this.deps.files.archive ||
      meeting.audioChunks.some((chunk) => chunk.path.endsWith(".m4a"))
    )
      return;
    const original = meeting.audioChunks;
    const archived = await this.deps.files.archive(original).catch((error: Error) => {
      this.deps.reportError?.(error);
      return undefined;
    });
    if (!archived?.length) return;
    meeting.pendingRemoval = original.map((chunk) => chunk.path);
    meeting.audioChunks = archived;
    await this.persist();
    await this.removeOriginals(meeting).catch((error: Error) => this.deps.reportError?.(error));
  }

  private async deleteAudioFiles(meeting: MeetingRecord) {
    await this.removeOriginals(meeting);
    for (const chunk of meeting.audioChunks) {
      await this.deps.files.deleteFile(chunk.path);
    }
    await this.deps.files.removeEmptyDirectory?.(meeting.id);
    meeting.audioChunks = [];
    meeting.audioDeleted = true;
  }

  async handleRuntimeEvent(event: MeetingRuntimeEvent) {
    switch (event.event) {
      case "error": {
        this.deps.reportError?.(new Error(event.message));
        if (!this.activeId) return;
        const meeting = this.find(this.activeId);
        this.clearCountdown();
        this.activeId = undefined;
        this.activePid = undefined;
        this.finishRecordingTask();
        const transcription = this.activeTranscription;
        this.activeTranscription = undefined;
        await transcription?.abort();
        await this.pendingAudio;
        meeting.status = "failed";
        meeting.error = event.message;
        meeting.endedAt = this.now();
        await this.persist();
        await this.deps.ui.setTrayBanner(null);
        await this.syncFloatingPanel(meeting);
        return;
      }
      case "meeting_updated": {
        if (this.detectedMeeting?.pid === event.pid && this.detectedMeeting.app === event.app)
          this.detectedMeeting = event;
        return;
      }
      case "meeting_detected": {
        const key = `${event.app}:${event.pid}`;
        if (
          this.activeId &&
          this.activePid === event.pid &&
          this.find(this.activeId).app === event.app &&
          this.countdown?.reason === "ended"
        )
          this.clearCountdown();
        if (this.activeId || this.dismissedKey === key) return;
        this.detectedMeeting = event;
        const settings = await this.deps.settings();
        const state: FloatingPanelViewState = { mode: "detected", app: event.app };
        await this.deps.ui.openFloatingPanel("floating", {
          mode: "detected",
          state,
          width: 364,
          height: 68,
          contentProtection: settings.contentProtection,
        });
        await this.deps.ui.setTrayBanner({
          id: `meeting-detected-${event.pid}`,
          title: `检测到正在进行的会议（${event.app}）`,
          ...(event.browser && { detail: "录音可能包含同一浏览器中其他标签页的声音。" }),
          actions: [
            { id: "start-recording", label: "开始录音", kind: "primary" },
            { id: "dismiss", label: "忽略", kind: "secondary" },
          ],
        });
        return;
      }
      case "meeting_ended": {
        const key = `${event.app}:${event.pid}`;
        if (
          this.activeId &&
          this.activePid === event.pid &&
          this.find(this.activeId).app === event.app &&
          !this.stopping
        ) {
          await this.beginCountdown(this.find(this.activeId), "ended");
          return;
        }
        if (this.dismissedKey === key) this.dismissedKey = undefined;
        if (
          this.detectedMeeting &&
          `${this.detectedMeeting.app}:${this.detectedMeeting.pid}` === key
        ) {
          this.detectedMeeting = undefined;
          await this.deps.ui.closeFloatingPanel("floating");
          await this.deps.ui.setTrayBanner(null);
        }
        return;
      }
      case "degraded": {
        if (this.activeId !== event.sessionId) return;
        const meeting = this.find(event.sessionId);
        meeting.degradedReason = event.reason;
        await this.persist();
        await this.syncFloatingPanel(meeting);
        return;
      }
      case "audio_chunk": {
        if (this.activeId !== event.sessionId) return;
        const meeting = this.find(event.sessionId);
        const previous = meeting.audioChunks.findLast((chunk) => chunk.track === event.track);
        const startMs = previous ? previous.startMs + previous.durationMs : 0;
        const ref: MeetingAudioChunkRef = {
          track: event.track,
          seq: event.seq,
          path: event.path,
          startMs,
          durationMs: event.durationMs,
          rms: event.rms,
        };
        meeting.audioChunks.push(ref);
        meeting.durationMs = Math.max(meeting.durationMs, startMs + event.durationMs);
        await this.persist();

        // Manual mode NEVER uploads audio during recording
        if (meeting.timing === "realtime" && this.activeTranscription) {
          const audio = await this.deps.files.readAudio(event.path);
          const input: AudioChunkInput = {
            track: event.track,
            seq: event.seq,
            audio,
            mimeType: "audio/wav",
            startMs,
            durationMs: event.durationMs,
            rms: event.rms,
          };
          await this.activeTranscription.pushChunk(input);
        }
        return;
      }
      case "level": {
        if (this.activeId !== event.sessionId) return;
        const meeting = this.find(event.sessionId);
        if (this.countdown?.reason === "silence" && Math.max(event.me, event.remote) >= 0.01)
          this.clearCountdown();
        this.lastLevels = { me: event.me, remote: event.remote };
        await this.syncFloatingPanel(meeting, this.lastLevels);
        return;
      }
      case "silence_timeout": {
        if (this.activeId !== event.sessionId) return;
        await this.beginCountdown(this.find(event.sessionId), "silence");
        return;
      }
      case "recording_stopped":
        return;
    }
  }

  private elapsed(meeting: MeetingRecord) {
    return Math.max(
      meeting.durationMs,
      (this.pausedAt ?? this.now()) - meeting.startedAt - this.pausedMs,
    );
  }

  private clearCountdown() {
    clearInterval(this.countdown?.timer);
    this.countdown = undefined;
  }

  private async beginCountdown(meeting: MeetingRecord, reason: "silence" | "ended") {
    if (this.stopping || meeting.status !== "recording" || this.countdown) return;
    const timer = setInterval(() => {
      if (this.countdown?.timer !== timer || this.activeId !== meeting.id) return;
      const remaining = --this.countdown.remaining;
      if (!remaining) this.clearCountdown();
      const update = remaining ? this.syncFloatingPanel(meeting) : this.stopRecording(meeting.id);
      void update.catch((error: Error) => this.deps.reportError?.(error));
    }, 1000);
    this.countdown = { timer, remaining: 10, reason };
    await this.syncFloatingPanel(meeting);
  }

  async continueRecording(id: string) {
    if (id !== this.activeId) throw new Error("会议已结束");
    this.clearCountdown();
    await this.syncFloatingPanel(this.find(id), this.lastLevels);
  }

  async dismissDetected() {
    if (this.detectedMeeting) {
      this.dismissedKey = `${this.detectedMeeting.app}:${this.detectedMeeting.pid}`;
      this.detectedMeeting = undefined;
    }
    await this.deps.ui.closeFloatingPanel("floating");
    await this.deps.ui.setTrayBanner(null);
  }

  async startRecording(options?: { app?: string; targetPid?: number; projectId?: string }) {
    if (this.activeId || this.starting || this.stopping) throw new Error("已有正在进行的会议录音");
    this.starting = true;
    this.endRecordingTask = this.deps.tasks?.begin("录音中");
    try {
      const settings = await this.deps.settings();
      const id = randomUUID();
      const app = options?.app ?? this.detectedMeeting?.app;
      const detected = this.detectedMeeting;
      const ownerPid = options?.targetPid ?? detected?.pid;
      // A helper can own the playback stream while the main process owns the window.
      const targetPid =
        options?.targetPid ??
        (detected?.outputPids.length === 1 ? detected.outputPids[0] : ownerPid);

      const meeting: MeetingRecord = {
        id,
        app,
        status: "recording",
        timing: settings.transcriptionTiming,
        startedAt: this.now(),
        durationMs: 0,
        audioChunks: [],
        transcript: [],
        projectId: options?.projectId,
      };

      let transcription: TranscriptionSession | undefined;
      if (meeting.timing === "realtime") {
        const asrConfig = await this.deps.asrConfig();
        meeting.transcriptionTarget = transcriptionTarget(asrConfig);
        transcription = await openTranscription(asrConfig, {
          onCommitted: (chunk) => {
            const ref = meeting.audioChunks.findLast(
              (ref) => ref.seq === chunk.seq && ref.track === chunk.track,
            );
            if (ref) ref.transcribed = true;
            void this.persist().catch((error: Error) => this.deps.reportError?.(error));
          },
          adapter: this.deps.asrAdapter,
          onSegment: (segment) => {
            if (segment.isFinal) meeting.transcript.push(segment);
            void this.syncFloatingPanel(meeting).catch((error: Error) =>
              this.deps.reportError?.(error),
            );
          },
          onError: (error) => this.deps.reportError?.(error),
        });
      }

      try {
        await this.deps.runtime.startRecording({
          sessionId: id,
          targetPid,
          outputDir: this.deps.files.outputDir(id),
        });
      } catch (error) {
        await transcription?.abort();
        throw error;
      }

      this.detectedMeeting = undefined;
      this.expanded = false;
      this.activeTranscription = transcription;
      this.meetings.unshift(meeting);
      this.activeId = id;
      this.pausedAt = undefined;
      this.pausedMs = 0;
      this.activePid = ownerPid;
      meeting.startedAt = this.now();
      try {
        await this.persist();

        await this.deps.ui.openFloatingPanel("floating", {
          mode: "recording",
          state: this.buildPanelState(meeting),
          width: 364,
          height: 68,
          contentProtection: settings.contentProtection,
        });
        await this.deps.ui.setTrayBanner({
          id: `meeting-rec-${id}`,
          title: app ? `正在录音 · ${app}` : "正在录制会议",
          actions: [{ id: "stop-recording", label: "停止录音", kind: "danger" }],
        });
        return meeting;
      } catch (error) {
        await this.sealRecording(id);
        await transcription?.abort();
        this.activeTranscription = undefined;
        meeting.status = "failed";
        meeting.error = "无法显示录音控制，已停止录音";
        meeting.endedAt = this.now();
        await this.persist();
        throw error;
      }
    } finally {
      this.starting = false;
      if (!this.activeId) this.finishRecordingTask();
    }
  }

  private finishRecordingTask() {
    this.endRecordingTask?.();
    this.endRecordingTask = undefined;
  }

  async pauseRecording() {
    if (!this.activeId) throw new Error("当前没有进行中的录音");
    const meeting = this.find(this.activeId);
    if (meeting.status === "paused") return meeting;
    this.clearCountdown();
    await this.deps.runtime.pause(meeting.id);
    this.pausedAt = this.now();
    meeting.status = "paused";
    await this.persist();
    await this.syncFloatingPanel(meeting);
    return meeting;
  }

  async resumeRecording() {
    if (!this.activeId) throw new Error("当前没有进行中的录音");
    const meeting = this.find(this.activeId);
    if (this.pausedAt === undefined) return meeting;
    await this.deps.runtime.resume(meeting.id);
    this.pausedMs += this.now() - this.pausedAt;
    this.pausedAt = undefined;
    meeting.status = "recording";
    await this.persist();
    await this.syncFloatingPanel(meeting);
    return meeting;
  }

  async toggleExpanded(expanded: boolean) {
    this.expanded = expanded;
    if (this.activeId) {
      const meeting = this.find(this.activeId);
      const state = this.buildPanelState(meeting, this.lastLevels);
      await this.deps.ui.updateFloatingPanel("floating", {
        mode: state.mode,
        state,
        width: expanded ? 400 : 364,
        height: expanded ? 320 : 68,
      });
    }
  }

  private async sealRecording(id: string) {
    if (this.stopping) throw new Error("录音正在停止");
    this.clearCountdown();
    this.stopping = true;
    try {
      await this.deps.runtime.stopRecording(id);
      await this.pendingAudio;
      this.activeId = undefined;
      this.activePid = undefined;
      this.finishRecordingTask();
      this.lastLevels = { me: 0, remote: 0 };
    } finally {
      this.stopping = false;
    }
  }

  async cancelRecording(
    confirmed = false,
  ): Promise<{ canceled: boolean; requiresConfirmation?: boolean; durationMs: number }> {
    if (!this.activeId) throw new Error("当前没有进行中的录音");
    const meeting = this.find(this.activeId);
    const durationMs = this.elapsed(meeting);
    if (durationMs >= CANCEL_CONFIRM_THRESHOLD_MS && !confirmed) {
      return { canceled: false, requiresConfirmation: true, durationMs };
    }
    const id = this.activeId;
    await this.sealRecording(id);
    if (this.activeTranscription) {
      await this.activeTranscription.abort();
      this.activeTranscription = undefined;
    }
    meeting.endedAt = this.now();
    try {
      await this.deleteAudioFiles(meeting);
    } catch (error) {
      meeting.status = "failed";
      meeting.error = "未能删除录音，请重试";
      await this.persist();
      await this.deps.ui.setTrayBanner(null).catch(() => {});
      throw error;
    }
    this.meetings = this.meetings.filter((m) => m.id !== id);
    await this.persist();
    await this.deps.ui.closeFloatingPanel("floating");
    await this.deps.ui.setTrayBanner(null);
    return { canceled: true, durationMs: meeting.durationMs };
  }

  async stopRecording(meetingId?: string): Promise<MeetingRecord> {
    if (!this.activeId) throw new Error("当前没有进行中的录音");
    if (meetingId && meetingId !== this.activeId) {
      throw new Error("该会议已不在录音中");
    }
    const finish = this.deps.tasks?.begin("保存录音与转写");
    return this.finishMeeting(this.find(this.activeId)).finally(finish);
  }

  private async finishMeeting(meeting: MeetingRecord): Promise<MeetingRecord> {
    const transcription = this.activeTranscription;
    await this.sealRecording(meeting.id);
    this.activeTranscription = undefined;
    meeting.endedAt = this.now();

    if (meeting.audioChunks.length === 0) {
      meeting.status = "failed";
      meeting.error = "未收到音频，请检查麦克风和系统录音权限";
      await transcription?.abort();
      await this.persist();
      await this.deps.ui.setTrayBanner(null);
      await this.syncFloatingPanel(meeting);
      return meeting;
    }
    if (meeting.timing === "manual") {
      await this.archiveAudio(meeting);
      meeting.status = "recorded";
      await this.persist();
      await this.deps.ui.setTrayBanner(null).catch(() => {});
      await this.deps.ui
        .updateFloatingPanel("floating", {
          mode: "recorded",
          width: 388,
          height: 68,
          state: this.buildPanelState(meeting),
        })
        .catch(() => {});
      return meeting;
    }

    meeting.status = "transcribing";
    await this.persist();
    await this.deps.ui.setTrayBanner(null).catch(() => {});
    await this.deps.ui
      .updateFloatingPanel("floating", {
        mode: "processing",
        state: this.buildPanelState(meeting),
      })
      .catch(() => {});

    try {
      if (transcription) {
        const finalSegments = await transcription.finish();
        if (meeting.error) throw new Error(meeting.error);
        meeting.transcript = finalSegments;
      }
      meeting.status = "finalizing";
      await this.finalizeNotes(meeting);
      return meeting;
    } catch (error) {
      meeting.status = "failed";
      meeting.error = error instanceof Error ? error.message : String(error);
      await this.persist();
      if (!this.activeId)
        await this.syncFloatingPanel(meeting).catch((error: Error) =>
          this.deps.reportError?.(error),
        );
      return meeting;
    }
  }

  async confirmTranscription(
    meetingId: string,
    overrideConfig?: Partial<AsrProviderConfig>,
  ): Promise<MeetingRecord> {
    const meeting = this.find(meetingId);
    if (meeting.status !== "recorded" && meeting.status !== "failed") {
      throw new Error(`当前状态不支持触发转写 · ${meeting.status}`);
    }
    if (meeting.audioDeleted || meeting.audioChunks.length === 0) {
      throw new Error("该会议没有可转写的本地录音文件");
    }
    meeting.status = "transcribing";
    meeting.error = undefined;
    await this.persist();
    if (!this.activeId)
      await this.syncFloatingPanel(meeting).catch((error: Error) => this.deps.reportError?.(error));

    try {
      const baseConfig = await this.deps.asrConfig();
      const config: AsrProviderConfig = {
        ...baseConfig,
        ...overrideConfig,
        apiKey: baseConfig.apiKey,
        baseUrl: baseConfig.baseUrl,
        protocol: baseConfig.protocol,
      };
      const inputs: AudioChunkInput[] = [];
      for (const chunk of meeting.audioChunks) {
        inputs.push({
          track: chunk.track,
          seq: chunk.seq,
          audio: await this.deps.files.readAudio(chunk.path),
          mimeType: "audio/wav",
          startMs: chunk.startMs,
          durationMs: chunk.durationMs,
          rms: chunk.rms,
        });
      }
      meeting.transcript = await transcribeRecording(config, inputs, {
        adapter: this.deps.asrAdapter,
      });
      meeting.status = "finalizing";
      await this.persist();
      await this.finalizeNotes(meeting);
      return meeting;
    } catch (error) {
      meeting.status = "failed";
      meeting.error = error instanceof Error ? error.message : String(error);
      await this.persist();
      if (!this.activeId)
        await this.syncFloatingPanel(meeting).catch((error: Error) =>
          this.deps.reportError?.(error),
        );
      return meeting;
    }
  }

  private async finalizeNotes(meeting: MeetingRecord, transcribed = true, notify = true) {
    if (!meeting.transcript.some((segment) => segment.text.trim()))
      throw new Error("没有有效逐字稿，已保留录音");
    const settings = await this.deps.settings();
    await this.persist();
    if (transcribed && settings.deleteAudioAfterTranscription) {
      await this.deleteAudioFiles(meeting);
      await this.persist();
    } else if (transcribed && meeting.audioChunks.length) {
      await this.archiveAudio(meeting);
    }
    const transcriptText = meeting.transcript
      .map((seg) => `[${seg.speaker}] ${seg.text}`)
      .join("\n");
    const system = [
      "你是一位精准的会议纪要助手。请基于以下逐字稿生成结构化 JSON：",
      '{"title": "简短标题", "summary": "核心摘要", "decisions": ["关键决议"], "actionItems": [{"text": "待办事项", "owner": "负责人（可选）"}]}',
      "严格使用原文语言，不要编造未讨论的内容。",
      settings.summaryPrompt,
    ]
      .filter(Boolean)
      .join("\n");

    const result = await this.deps.agent.complete({
      system,
      prompt: transcriptText,
    });
    const fallbackTitle = meeting.app ? `${meeting.app} 会议纪要` : "会议纪要";
    meeting.notes = parseNotesFromAgentOutput(
      result.text,
      fallbackTitle,
      result.provider,
      this.now(),
    );
    meeting.status = "ready";
    meeting.error = undefined;
    await this.persist();
    if (!notify || this.activeId) return;
    await this.deps.ui
      .updateFloatingPanel("floating", {
        mode: "ready",
        state: this.buildPanelState(meeting),
      })
      .catch(() => {});
  }

  async regenerateNotes(meetingId: string): Promise<MeetingRecord> {
    const meeting = this.find(meetingId);
    if (!["failed", "ready"].includes(meeting.status) || !meeting.transcript.length)
      throw new Error("当前会议没有可重新生成纪要的逐字稿");
    meeting.status = "finalizing";
    await this.persist();
    try {
      await this.finalizeNotes(meeting, false);
      return meeting;
    } catch (error) {
      meeting.status = "failed";
      meeting.error = error instanceof Error ? error.message : "重新生成失败";
      await this.persist();
      throw error;
    }
  }

  async deleteAudio(meetingId: string): Promise<MeetingRecord> {
    const meeting = this.find(meetingId);
    if (["recording", "paused", "transcribing", "finalizing"].includes(meeting.status))
      throw new Error("请在录音和处理完成后再删除音频");
    await this.deleteAudioFiles(meeting);
    await this.persist();
    return meeting;
  }

  async deleteMeeting(meetingId: string) {
    await this.deleteAudio(meetingId);
    this.meetings = this.meetings.filter((meeting) => meeting.id !== meetingId);
    await this.persist();
  }

  async createTodoFromItem(
    meetingId: string,
    itemId: string,
    projectId: string,
  ): Promise<MeetingActionItem> {
    const meeting = this.find(meetingId);
    const item = meeting.notes?.actionItems.find((entry) => entry.id === itemId);
    if (!item) throw new Error("未找到对应的会议待办项");
    const created = await this.deps.todos.create({
      projectId,
      title: item.text,
      prompt: `来自会议纪要《${meeting.notes?.title ?? "会议"}》的待办事项：${item.text}${item.owner ? `（负责人：${item.owner}）` : ""}`,
      idempotencyKey: `meeting:${meeting.id}:item:${item.id}`,
    });
    item.convertedTodoId = created.id;
    meeting.projectId = meeting.projectId ?? projectId;
    await this.persist();
    return item;
  }

  exportMarkdown(meetingId: string): string {
    return exportMeetingMarkdown(this.find(meetingId));
  }

  private buildPanelState(
    meeting: MeetingRecord,
    levels?: { me: number; remote: number },
  ): FloatingPanelViewState {
    if (meeting.status === "recording" || meeting.status === "paused") {
      return {
        mode: this.expanded ? "expanded" : "recording",
        meetingId: meeting.id,
        app: meeting.app,
        paused: meeting.status === "paused",
        timing: meeting.timing,
        durationMs: this.elapsed(meeting),
        silenceCountdownSec: this.countdown?.remaining,
        levels,
        degradedReason: meeting.degradedReason,
        recentSegments: meeting.transcript.slice(-8),
      };
    }
    if (meeting.status === "recorded") {
      return {
        mode: "recorded",
        meetingId: meeting.id,
        app: meeting.app,
        durationMs: meeting.durationMs,
      };
    }
    if (meeting.status === "transcribing" || meeting.status === "finalizing") {
      return {
        mode: "processing",
        meetingId: meeting.id,
        app: meeting.app,
      };
    }
    if (meeting.status === "ready") {
      return {
        mode: "ready",
        meetingId: meeting.id,
        title: meeting.notes?.title,
      };
    }
    return {
      mode: "failed",
      meetingId: meeting.id,
      error: meeting.error,
    };
  }

  private async syncFloatingPanel(meeting: MeetingRecord, levels?: { me: number; remote: number }) {
    const state = this.buildPanelState(meeting, levels);
    if (state.mode !== "expanded" && this.expanded) {
      this.expanded = false;
      await this.deps.ui.updateFloatingPanel("floating", {
        mode: state.mode,
        state,
        width: 364,
        height: 68,
      });
      return;
    }
    await this.deps.ui.updateFloatingPanel("floating", { mode: state.mode, state });
  }
}
