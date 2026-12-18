import { describe, expect, it, vi } from "vitest";
import type { AsrAdapter, AudioChunkInput, TranscriptSegment } from "../../src/transcription/types";
import {
  MeetingManager,
  type MeetingRuntimeAdapter,
  type MeetingSettings,
} from "../../src/session/manager";
import type { MeetingRuntimeEvent } from "../../src/session/types";

function createHarness(overrides?: {
  settings?: Partial<MeetingSettings>;
  now?: () => number;
  asrConfig?: () => Promise<{
    protocol: "openai-audio";
    baseUrl: string;
    model: string;
    apiKey: string;
  }>;
}) {
  const store = new Map<string, unknown>();
  const deletedFiles: string[] = [];
  const deleteFile = vi.fn(async (path: string) => {
    deletedFiles.push(path);
  });
  const runtimeListeners = new Set<(ev: MeetingRuntimeEvent) => void>();
  const panelEvents: { kind: string; payload: unknown }[] = [];
  const trayBanners: unknown[] = [];
  const createdTodos: unknown[] = [];

  const settings: MeetingSettings = {
    transcriptionTiming: "realtime",
    deleteAudioAfterTranscription: false,
    audioRetentionDays: 30,
    watchedApps: ["Zoom"],
    contentProtection: true,
    summaryPrompt: "",
    ...overrides?.settings,
  };

  const runtime: MeetingRuntimeAdapter = {
    watch: vi.fn(async () => {}),
    startRecording: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
    stopRecording: vi.fn(async () => {}),
    onEvent(handler) {
      runtimeListeners.add(handler);
      return () => runtimeListeners.delete(handler);
    },
  };

  const transcribeChunk = vi.fn(
    async (_cfg, chunk: AudioChunkInput): Promise<TranscriptSegment[]> => [
      {
        id: `seg-${chunk.seq}`,
        track: chunk.track,
        speaker: chunk.track === "me" ? "我" : "对方",
        text: `分片 ${chunk.seq} 内容`,
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        isFinal: true,
      },
    ],
  );

  const transcribeFull = vi.fn(
    async (_cfg, tracks: readonly AudioChunkInput[]): Promise<TranscriptSegment[]> =>
      tracks.map((chunk) => ({
        id: `full-${chunk.seq}`,
        track: chunk.track,
        speaker: chunk.track === "me" ? "我" : "对方",
        text: `整段 ${chunk.seq} 内容`,
        startMs: chunk.startMs,
        endMs: chunk.startMs + chunk.durationMs,
        isFinal: true,
      })),
  );

  const asrAdapter: AsrAdapter = {
    protocol: "openai-audio",
    supportsStreaming: false,
    transcribeChunk,
    transcribeFull,
  };

  const agentComplete = vi.fn(async () => ({
    text: JSON.stringify({
      title: "产品周会",
      summary: "确认了内置会议纪要的发布计划。",
      decisions: ["默认关闭，启用自动授权后台"],
      actionItems: [{ text: "完成 macOS 打包验证", owner: "Jayden" }],
    }),
    provider: "codex",
  }));

  const manager = new MeetingManager({
    storage: {
      get: async <T>(key: string) => store.get(key) as T | undefined,
      set: async (key, value) => {
        store.set(key, structuredClone(value));
      },
    },
    settings: async () => settings,
    asrConfig:
      overrides?.asrConfig ??
      (async () => ({
        protocol: "openai-audio",
        baseUrl: "https://api.openai.com/v1",
        model: "gpt-4o-transcribe",
        apiKey: "test-key",
      })),
    asrAdapter,
    runtime,
    agent: { complete: agentComplete },
    todos: {
      create: async (input) => {
        createdTodos.push(input);
        return { id: `todo-${createdTodos.length}` };
      },
    },
    ui: {
      openFloatingPanel: async (panelId, options) => {
        panelEvents.push({ kind: "open", payload: { panelId, options } });
      },
      updateFloatingPanel: async (panelId, patch) => {
        panelEvents.push({ kind: "update", payload: { panelId, patch } });
      },
      closeFloatingPanel: async (panelId) => {
        panelEvents.push({ kind: "close", payload: { panelId } });
      },
      openPage: async () => {},
      setTrayBanner: async (banner) => {
        trayBanners.push(banner);
      },
    },
    files: {
      outputDir: (sessionId) => `/tmp/termo-test/${sessionId}`,
      readAudio: async () => new Uint8Array([1, 2, 3]),
      deleteFile,
    },
    now: overrides?.now,
  });

  async function emit(event: MeetingRuntimeEvent) {
    await manager.handleRuntimeEvent(event);
  }

  return {
    manager,
    settings,
    store,
    deletedFiles,
    deleteFile,
    panelEvents,
    trayBanners,
    createdTodos,
    transcribeChunk,
    transcribeFull,
    agentComplete,
    runtime,
    emit,
  };
}

describe("MeetingManager E2E workflows", () => {
  it("keeps both simultaneous tracks on one clock and retains audio after a partial ASR failure", async () => {
    const h = createHarness({ settings: { deleteAudioAfterTranscription: true } });
    await h.manager.start();
    const { id } = await h.manager.startRecording();
    h.transcribeChunk
      .mockResolvedValueOnce([
        {
          id: "first",
          track: "me",
          speaker: "我",
          text: "会议开始",
          startMs: 0,
          endMs: 2000,
          isFinal: true,
        },
      ])
      .mockRejectedValue(new Error("provider offline"));
    for (const track of ["me", "remote"] as const) {
      await h.emit({
        event: "audio_chunk",
        sessionId: id,
        track,
        seq: 1,
        path: track + ".wav",
        durationMs: 2000,
        rms: 0.2,
      });
    }
    const result = await h.manager.stopRecording();
    expect(result.status).toBe("failed");
    expect(result.error).toContain("provider offline");
    expect(result.transcript[0].text).toBe("会议开始");
    expect(result.durationMs).toBe(2000);
    expect(result.audioChunks.map((chunk) => chunk.startMs)).toEqual([0, 0]);
    expect(h.deletedFiles).toEqual([]);
    expect(h.agentComplete).not.toHaveBeenCalled();
  });

  it("keeps the file reference for retry when cancel cannot delete the audio", async () => {
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    await h.manager.start();
    const meeting = await h.manager.startRecording();
    await h.emit({
      event: "audio_chunk",
      sessionId: meeting.id,
      track: "me",
      seq: 1,
      path: "me.wav",
      durationMs: 2000,
      rms: 0.2,
    });
    h.deleteFile.mockRejectedValueOnce(new Error("permission denied"));
    await expect(h.manager.cancelRecording()).rejects.toThrow("permission denied");
    expect(meeting.status).toBe("failed");
    expect(meeting.audioChunks).toHaveLength(1);
    expect(meeting.audioDeleted).not.toBe(true);
    expect((await h.manager.deleteAudio(meeting.id)).audioDeleted).toBe(true);
    expect(h.deletedFiles).toEqual(["me.wav"]);
  });

  it("deletes the meeting only after all recordings have been removed", async () => {
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    await h.manager.start();
    const meeting = await h.manager.startRecording();
    await expect(h.manager.deleteMeeting(meeting.id)).rejects.toThrow(/删除音频/);
    await h.emit({
      event: "audio_chunk",
      sessionId: meeting.id,
      track: "me",
      seq: 1,
      path: "me.wav",
      durationMs: 1000,
      rms: 0.5,
    });
    await h.manager.stopRecording();
    h.deleteFile.mockRejectedValueOnce(new Error("file locked"));
    await expect(h.manager.deleteMeeting(meeting.id)).rejects.toThrow("file locked");
    expect(h.manager.getMeeting(meeting.id)?.audioChunks).toHaveLength(1);
    await h.manager.deleteMeeting(meeting.id);
    expect(h.deletedFiles).toEqual(["me.wav"]);
    expect(h.manager.listMeetings()).toEqual([]);
    expect(h.store.get("meetings:v1")).toEqual([]);
  });

  it("fails instead of finalizing an empty session or deleting audio", async () => {
    const h = createHarness({ settings: { deleteAudioAfterTranscription: true } });
    await h.manager.start();
    await h.manager.startRecording();
    const result = await h.manager.stopRecording();
    expect(result.status).toBe("failed");
    expect(result.error).toContain("未收到音频");
    expect(h.agentComplete).not.toHaveBeenCalled();
  });

  it("prevents deletion and regeneration from changing a live recording", async () => {
    const h = createHarness();
    await h.manager.start();
    const meeting = await h.manager.startRecording();
    await expect(h.manager.deleteAudio(meeting.id)).rejects.toThrow(/删除音频/);
    await expect(h.manager.regenerateNotes(meeting.id)).rejects.toThrow(/逐字稿/);
    expect(meeting.status).toBe("recording");
    expect(h.deletedFiles).toEqual([]);
    await h.manager.cancelRecording();
  });

  it("leaves no active recording after a runtime error", async () => {
    const h = createHarness();
    await h.manager.start();
    const { id } = await h.manager.startRecording();
    await h.emit({ event: "error", message: "录音进程已断开" });
    expect(h.manager.getActiveStatus()).toBeNull();
    expect(h.manager.getMeeting(id)).toMatchObject({ status: "failed", error: "录音进程已断开" });
  });

  it("waits for the final chunk before sealing a manual recording", async () => {
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    await h.manager.start();
    const { id } = await h.manager.startRecording();
    vi.mocked(h.runtime.stopRecording).mockImplementation(async () => {
      await h.emit({
        event: "audio_chunk",
        sessionId: id,
        track: "me",
        seq: 1,
        path: "tail.wav",
        durationMs: 350,
        rms: 0.3,
      });
    });
    expect((await h.manager.stopRecording()).durationMs).toBe(350);
  });

  it("excludes pauses from the recording clock and the discard threshold", async () => {
    let now = 1000;
    const h = createHarness({ now: () => now, settings: { transcriptionTiming: "manual" } });
    await h.manager.start();
    await h.manager.startRecording();
    now += 1500;
    await h.manager.pauseRecording();
    now += 60000;
    expect(h.manager.getActiveStatus()?.elapsedMs).toBe(1500);
    await h.manager.resumeRecording();
    now += 2500;
    expect(h.manager.getActiveStatus()?.elapsedMs).toBe(4000);
    expect((await h.manager.cancelRecording()).canceled).toBe(true);
  });

  it("cancels the silence countdown on speech and allows one explicit extension after meeting exit", async () => {
    vi.useFakeTimers();
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    try {
      await h.manager.start();
      const { id } = await h.manager.startRecording({ app: "Zoom", targetPid: 45 });
      const silence = { event: "silence_timeout" as const, sessionId: id, silenceMs: 120000 };
      await h.emit(silence);
      await vi.advanceTimersByTimeAsync(5000);
      expect(h.manager.getActiveStatus()?.silenceCountdownSec).toBe(5);
      await h.emit({ event: "level", sessionId: id, me: 0.5, remote: 0 });
      expect(h.manager.getActiveStatus()?.silenceCountdownSec).toBeUndefined();
      await h.emit({ event: "meeting_ended", app: "Zoom", pid: 45 });
      await h.manager.continueRecording(id);
      await vi.advanceTimersByTimeAsync(12000);
      expect(h.runtime.stopRecording).not.toHaveBeenCalled();
      await h.emit(silence);
      await vi.advanceTimersByTimeAsync(10000);
      expect(h.runtime.stopRecording).toHaveBeenCalledExactlyOnceWith(id);
      expect(h.manager.getActiveStatus()).toBeNull();
    } finally {
      await h.manager.dispose();
      vi.useRealTimers();
    }
  });

  it.each([false, true])(
    "recovers only missing realtime chunks if the destination is unchanged (changed=%s)",
    async (changed) => {
      const h = createHarness();
      await h.manager.start();
      const { id } = await h.manager.startRecording();
      await h.emit({
        event: "audio_chunk",
        sessionId: id,
        track: "me",
        seq: 1,
        path: "first.wav",
        durationMs: 1000,
        rms: 0.4,
      });
      const meeting = h.manager.getMeeting(id)!;
      await vi.waitFor(() => expect(meeting.audioChunks[0].transcribed).toBe(true));
      const persisted = structuredClone(meeting);
      persisted.audioChunks.push({
        ...persisted.audioChunks[0],
        seq: 2,
        startMs: 1000,
        path: "second.wav",
        transcribed: false,
      });
      await h.manager.dispose();
      const restarted = createHarness(
        changed
          ? {
              asrConfig: async () => ({
                protocol: "openai-audio",
                model: "changed",
                baseUrl: "https://example.invalid",
                apiKey: "fake",
              }),
            }
          : {},
      );
      restarted.store.set("meetings:v1", [persisted]);
      await restarted.manager.start();
      await vi.waitFor(() =>
        expect(restarted.manager.getMeeting(id)?.status).toBe(changed ? "failed" : "ready"),
      );
      if (changed) {
        expect(restarted.transcribeFull).not.toHaveBeenCalled();
        expect(restarted.deletedFiles).toEqual([]);
      } else {
        expect(restarted.transcribeFull).toHaveBeenCalledTimes(1);
        expect(restarted.transcribeFull.mock.calls[0][1].map((chunk) => chunk.seq)).toEqual([2]);
        expect(restarted.manager.getMeeting(id)?.transcript).toHaveLength(2);
        expect(restarted.agentComplete).toHaveBeenCalledOnce();
      }
      await restarted.manager.dispose();
    },
  );

  it("prompts without recording, targets the output helper and tracks exit by application PID", async () => {
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    await h.manager.start();
    const detected: MeetingRuntimeEvent = {
      event: "meeting_detected",
      app: "Google Meet · Chrome",
      pid: 51,
      inputPids: [52],
      outputPids: [53],
      browser: true,
      confidence: "high",
    };
    await h.emit(detected);
    expect(h.runtime.startRecording).not.toHaveBeenCalled();
    await h.emit({ ...detected, event: "meeting_updated", outputPids: [54] });
    expect(h.trayBanners).toHaveLength(1);
    await h.manager.startRecording();
    expect(h.runtime.startRecording).toHaveBeenCalledWith(
      expect.objectContaining({ targetPid: 54 }),
    );
    await h.emit({ event: "meeting_ended", app: detected.app, pid: 51 });
    expect(h.manager.getActiveStatus()?.silenceCountdownSec).toBe(10);
    await h.manager.dispose();
  });

  it("suppresses repeat prompts after dismissDetected until meeting_ended", async () => {
    const h = createHarness();
    await h.manager.start();

    const detected: MeetingRuntimeEvent = {
      event: "meeting_detected",
      app: "Zoom",
      pid: 101,
      inputPids: [101],
      outputPids: [],
      confidence: "medium",
      browser: false,
    };
    await h.emit(detected);
    expect(h.panelEvents.filter((e) => e.kind === "open")).toHaveLength(1);

    await h.manager.dismissDetected();
    expect(h.panelEvents.at(-1)?.kind).toBe("close");

    // Same meeting detected again -> ignored
    await h.emit(detected);
    expect(h.panelEvents.filter((e) => e.kind === "open")).toHaveLength(1);

    // Meeting ends, then new detection -> prompts again
    await h.emit({ event: "meeting_ended", app: "Zoom", pid: 101 });
    await h.emit(detected);
    expect(h.panelEvents.filter((e) => e.kind === "open")).toHaveLength(2);
  });

  it("runs realtime recording -> live transcription -> 4-section notes -> todo & markdown export", async () => {
    const h = createHarness({
      settings: { transcriptionTiming: "realtime", deleteAudioAfterTranscription: true },
    });
    await h.manager.start();

    const started = await h.manager.startRecording({ app: "Zoom" });
    await h.emit({
      event: "audio_chunk",
      sessionId: started.id,
      track: "me",
      seq: 1,
      path: "/tmp/termo-test/me-1.wav",
      durationMs: 2_000,
      rms: 0.3,
    });
    const finished = await h.manager.stopRecording();

    expect(h.transcribeChunk).toHaveBeenCalledTimes(1);
    expect(h.agentComplete).toHaveBeenCalledTimes(1);
    expect(finished.status).toBe("ready");
    expect(finished.audioDeleted).toBe(true);
    expect(h.deletedFiles).toEqual(["/tmp/termo-test/me-1.wav"]);
    expect(finished.notes?.title).toBe("产品周会");
    expect(finished.notes?.decisions).toEqual(["默认关闭，启用自动授权后台"]);
    expect(finished.notes?.actionItems).toHaveLength(1);

    // Convert action item to project Todo
    const item = await h.manager.createTodoFromItem(
      finished.id,
      finished.notes!.actionItems[0].id,
      "proj-1",
    );
    expect(item.convertedTodoId).toBe("todo-1");
    expect(h.createdTodos).toHaveLength(1);

    // Export Markdown
    const md = h.manager.exportMarkdown(finished.id);
    expect(md).toContain("# 产品周会");
    expect(md).toContain("## 核心摘要");
    expect(md).toContain("## 关键决议");
    expect(md).toContain("## 待办事项");
    expect(md).toContain("## 逐字稿");
  });

  it("manual mode uploads zero audio during recording, seals to recorded, and transcribes only after confirmation", async () => {
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    await h.manager.start();

    const started = await h.manager.startRecording({ app: "Feishu" });
    await h.emit({
      event: "audio_chunk",
      sessionId: started.id,
      track: "remote",
      seq: 1,
      path: "/tmp/termo-test/remote-1.wav",
      durationMs: 3_000,
      rms: 0.4,
    });

    // Zero upload during recording!
    expect(h.transcribeChunk).not.toHaveBeenCalled();
    expect(h.transcribeFull).not.toHaveBeenCalled();

    const sealed = await h.manager.stopRecording();
    expect(sealed.status).toBe("recorded");
    expect(h.transcribeFull).not.toHaveBeenCalled();
    expect(h.agentComplete).not.toHaveBeenCalled();

    // User explicitly confirms transcription
    const ready = await h.manager.confirmTranscription(sealed.id);
    expect(h.transcribeFull).toHaveBeenCalledTimes(1);
    expect(h.agentComplete).toHaveBeenCalledTimes(1);
    expect(ready.status).toBe("ready");
    expect(ready.transcript[0].text).toBe("整段 1 内容");
  });

  it("discards <30s recordings immediately on cancel, and requires confirmation for >=30s", async () => {
    const h = createHarness({ settings: { transcriptionTiming: "manual" } });
    await h.manager.start();

    // <30s -> discards immediately
    const shortRec = await h.manager.startRecording();
    await h.emit({
      event: "audio_chunk",
      sessionId: shortRec.id,
      track: "me",
      seq: 1,
      path: "/tmp/termo-test/short.wav",
      durationMs: 10_000,
      rms: 0.2,
    });
    const shortRes = await h.manager.cancelRecording(false);
    expect(shortRes.canceled).toBe(true);
    expect(h.manager.listMeetings()).toHaveLength(0);

    // >=30s -> requires confirmation first
    const longRec = await h.manager.startRecording();
    await h.emit({
      event: "audio_chunk",
      sessionId: longRec.id,
      track: "me",
      seq: 1,
      path: "/tmp/termo-test/long.wav",
      durationMs: 35_000,
      rms: 0.2,
    });
    const firstTry = await h.manager.cancelRecording(false);
    expect(firstTry).toEqual({ canceled: false, requiresConfirmation: true, durationMs: 35_000 });
    expect(h.manager.listMeetings()).toHaveLength(1);

    const confirmed = await h.manager.cancelRecording(true);
    expect(confirmed.canceled).toBe(true);
    expect(h.manager.listMeetings()).toHaveLength(0);
  });

  it("recovers crashed recordings on startup and cleans up audio older than 30 days", async () => {
    const now = 1_800_000_000_000;
    const h = createHarness({ now: () => now });
    h.store.set("meetings:v1", [
      {
        id: "crashed-1",
        status: "recording",
        timing: "manual",
        startedAt: now - 60_000,
        durationMs: 15_000,
        audioChunks: [
          {
            track: "me",
            seq: 1,
            path: "/tmp/crashed.wav",
            startMs: 0,
            durationMs: 15_000,
            rms: 0.2,
          },
        ],
        transcript: [],
      },
      {
        id: "crashed-transcribing",
        status: "transcribing",
        timing: "manual",
        startedAt: now - 50_000,
        durationMs: 15_000,
        audioChunks: [],
        transcript: [],
      },
      {
        id: "crashed-finalizing",
        status: "finalizing",
        timing: "realtime",
        startedAt: now - 40_000,
        durationMs: 15_000,
        audioChunks: [],
        transcript: [
          {
            id: "s1",
            track: "me",
            speaker: "我",
            text: "你好",
            startMs: 0,
            endMs: 1000,
            isFinal: true,
          },
        ],
      },
      {
        id: "expired-1",
        status: "ready",
        timing: "realtime",
        startedAt: now - 31 * 24 * 60 * 60 * 1000,
        durationMs: 60_000,
        audioChunks: [
          { track: "me", seq: 1, path: "/tmp/old.wav", startMs: 0, durationMs: 60_000, rms: 0.2 },
        ],
        transcript: [],
      },
    ]);

    await h.manager.start();

    expect(h.manager.getMeeting("crashed-1")?.status).toBe("recorded");
    expect(h.manager.getMeeting("crashed-transcribing")?.status).toBe("recorded");
    expect(h.manager.getMeeting("crashed-finalizing")?.status).toBe("failed");
    expect(h.manager.getMeeting("expired-1")?.audioDeleted).toBe(true);
    expect(h.deletedFiles).toEqual(["/tmp/old.wav"]);
  });

  it("does not leave an active recording locked when asrConfig rejects (e.g. missing API key)", async () => {
    let keyConfigured = false;
    const h = createHarness({
      settings: { transcriptionTiming: "realtime" },
      asrConfig: async () => {
        if (!keyConfigured) throw new Error("请先配置 API Key");
        return {
          protocol: "openai-audio",
          baseUrl: "https://api.openai.com/v1",
          model: "gpt-4o-transcribe",
          apiKey: "configured-key",
        };
      },
    });
    await h.manager.start();

    await expect(h.manager.startRecording({ app: "Zoom" })).rejects.toThrow(/API Key/);
    expect(h.manager.listMeetings()).toHaveLength(0);

    keyConfigured = true;
    const started = await h.manager.startRecording({ app: "Zoom" });
    expect(started.status).toBe("recording");
  });
});
