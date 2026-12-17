import { findAsrPreset } from "./transcription/presets";
import { transcriptionCredential } from "./transcription/credentials";
import { spawnMeetingRuntime } from "./session/runtime";
import { mixRecording } from "./audio/playback";
import { recordingFiles } from "./audio/files";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Activate, ServerExtensionContext } from "@termo/extension/backend";
import { meetingNotesContract } from "./contract";
import { MeetingManager, type MeetingSettings } from "./session/manager";
import type { AsrProtocol, AsrProviderConfig, TranscriptionTiming } from "./transcription/types";

export const activate: Activate = async (ctx: ServerExtensionContext) => {
  const dataRoot = join(process.env.TERMO_DATA_DIR ?? join(homedir(), ".termo"), "meeting-notes");
  await mkdir(dataRoot, { recursive: true, mode: 0o700 });
  const runtimeBin = process.env.TERMO_RUNTIME_BIN ?? "termo-runtime";
  const runtimeProc = spawnMeetingRuntime(runtimeBin);

  async function readSettings(): Promise<MeetingSettings> {
    const [
      transcriptionTiming,
      deleteAudioAfterTranscription,
      audioRetentionDays,
      watchedAppsRaw,
      contentProtection,
      summaryPrompt,
    ] = await Promise.all([
      ctx.settings.get<TranscriptionTiming>("transcriptionTiming"),
      ctx.settings.get<boolean>("deleteAudioAfterTranscription"),
      ctx.settings.get<number>("audioRetentionDays"),
      ctx.settings.get<string>("watchedApps"),
      ctx.settings.get<boolean>("contentProtection"),
      ctx.settings.get<string>("summaryPrompt"),
    ]);
    return {
      transcriptionTiming: transcriptionTiming ?? "realtime",
      deleteAudioAfterTranscription: Boolean(deleteAudioAfterTranscription),
      audioRetentionDays: Number(audioRetentionDays) || 30,
      watchedApps: (watchedAppsRaw ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      contentProtection: contentProtection ?? true,
      summaryPrompt: summaryPrompt ?? "",
    };
  }

  const configured = new Map<string, boolean>();
  async function provider() {
    const [selection, protocol, endpoint, model, diarize] = await Promise.all([
      ctx.settings.get<string>("preset"),
      ctx.settings.get<AsrProtocol>("protocol"),
      ctx.settings.get<string>("baseUrl"),
      ctx.settings.get<string>("model"),
      ctx.settings.get<boolean>("diarize"),
    ]);
    const preset = findAsrPreset(selection ?? "custom");
    const needsResource = preset?.defaultBaseUrl.includes("<resource>");
    const baseUrl = needsResource ? endpoint : (preset?.defaultBaseUrl ?? endpoint);
    const origin = URL.parse(baseUrl ?? "")?.origin;
    const resourceMissing = needsResource && (!origin || origin === "https://api.openai.com");
    return {
      origin: resourceMissing ? undefined : origin,
      preset: preset?.id ?? "custom",
      protocol: preset?.protocol ?? protocol ?? "openai-audio",
      baseUrl: baseUrl ?? "https://api.openai.com/v1",
      model: preset?.defaultModel ?? model ?? "gpt-4o-transcribe-diarize",
      diarize: (preset?.supportsDiarization ?? true) && (diarize ?? true),
    };
  }
  async function credential(endpoint: string, value?: string) {
    if (value === undefined && configured.has(endpoint)) return configured.get(endpoint)!;
    const stored = await transcriptionCredential(
      runtimeBin,
      dataRoot,
      endpoint,
      value === undefined ? "has" : { set: value },
    );
    const present = Boolean((value ?? stored).trim());
    configured.set(endpoint, present);
    return present;
  }

  async function readAsrConfig(): Promise<AsrProviderConfig> {
    const target = await provider();
    if (!target.origin) throw new Error("请在扩展设置中填写转写服务地址");
    const apiKey = await transcriptionCredential(runtimeBin, dataRoot, target.baseUrl, "get");
    if (!apiKey) throw new Error("请先在会议纪要设置中配置语音转写 API Key");
    return { ...target, apiKey };
  }

  const files = recordingFiles(dataRoot);
  const manager = new MeetingManager({
    reportError: () => ctx.log("meeting.error", { level: "error" }),
    storage: {
      get: (key) => ctx.storage.get(key),
      set: (key, value) => ctx.storage.set(key, value),
    },
    settings: readSettings,
    asrConfig: readAsrConfig,
    runtime: runtimeProc.adapter,
    agent: { complete: (input) => ctx.agent.complete(input) },
    todos: { create: (input) => ctx.todos.create(input) },
    ui: {
      openFloatingPanel: (panelId, options) => ctx.ui.openFloatingPanel(panelId, options),
      updateFloatingPanel: (panelId, patch) => ctx.ui.updateFloatingPanel(panelId, patch),
      closeFloatingPanel: (panelId) => ctx.ui.closeFloatingPanel(panelId),
      openPage: (pageId) => ctx.ui.openPage(pageId),
      setTrayBanner: (banner) => ctx.tray.setBanner(banner),
    },
    files,
  });

  await manager.start();

  const disposers = [
    ctx.operations.handle("start-recording", () => manager.startRecording()),
    ctx.operations.handle("stop-recording", () => manager.stopRecording()),
    ctx.operations.handle("dismiss", () => manager.dismissDetected()),
    ctx.operations.handle("open-notes", () => ctx.ui.openPage("main")),
    ctx.backend.handle(meetingNotesContract, {
      start: (input) => manager.startRecording(input),
      pause: () => manager.pauseRecording(),
      resume: () => manager.resumeRecording(),
      stop: (input) => manager.stopRecording(input?.meetingId),
      getActiveStatus: () => manager.getActiveStatus(),
      openMain: () => ctx.ui.openPage("main"),
      getProviderInfo: async () => {
        const settings = await readSettings();
        const { protocol, model, preset, baseUrl, origin } = await provider();
        return {
          protocol,
          model,
          preset,
          timing: settings.transcriptionTiming,
          origin,
          configured: origin ? await credential(baseUrl).catch(() => false) : false,
        };
      },
      getAudioDataUrl: async ({ meetingId }) => {
        const meeting = manager.getMeeting(meetingId);
        if (!meeting || meeting.audioDeleted || meeting.audioChunks.length === 0) return null;
        const wave = await mixRecording(meeting.audioChunks, files.readAudio);
        return "data:audio/wav;base64," + wave.toString("base64");
      },
      cancel: (input) => manager.cancelRecording(Boolean(input?.confirmed)),
      dismissDetected: () => manager.dismissDetected(),
      continueRecording: ({ meetingId }) => manager.continueRecording(meetingId),
      toggleExpanded: ({ expanded }) => manager.toggleExpanded(expanded),
      confirmTranscription: ({ meetingId, overrideConfig }) =>
        manager.confirmTranscription(meetingId, overrideConfig),
      regenerateNotes: ({ meetingId }) => manager.regenerateNotes(meetingId),
      listMeetings: (input) => manager.listMeetings(input),
      getMeeting: ({ meetingId }) => manager.getMeeting(meetingId) ?? null,
      deleteMeeting: ({ meetingId }) => manager.deleteMeeting(meetingId),
      deleteAudio: ({ meetingId }) => manager.deleteAudio(meetingId),
      createTodoFromItem: ({ meetingId, itemId, projectId }) =>
        manager.createTodoFromItem(meetingId, itemId, projectId),
      exportMarkdown: ({ meetingId }) => manager.exportMarkdown(meetingId),
      saveApiKey: async ({ apiKey, origin }) => {
        const target = await provider();
        if (!target.origin || origin !== target.origin)
          throw new Error("转写服务地址已变更，请重新确认后保存");
        await credential(target.baseUrl, apiKey.trim());
        return { configured: apiKey.trim().length > 0 };
      },
      hasApiKey: async () => {
        const target = await provider();
        const present = target.origin ? await credential(target.baseUrl) : false;
        return { configured: present };
      },
    }),
  ];

  return async () => {
    for (const dispose of disposers) dispose();
    await manager.dispose();
    runtimeProc.stop();
  };
};
