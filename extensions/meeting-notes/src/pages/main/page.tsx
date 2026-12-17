import {
  copyTextToClipboard,
  formatTimestamp,
  formatDuration,
  formatDateTime,
  dateGroupLabel,
  emptyTranscriptHint,
} from "./format";
import { MicIcon, SearchIcon, KeyIcon, PlayIcon, PauseIcon, CopyIcon } from "./icons";
import { settings } from "@termo/extension/page";
import { ASR_PROVIDER_PRESETS } from "../../transcription/presets";
import styles from "./style.css";
import { backend, useMeetings, useRecording } from "./use-meetings";
import { useEffect, useInsertionEffect, useMemo, useRef, useState } from "react";
import type { MeetingRecord } from "../../session/types";
const STATUS_META: Record<
  MeetingRecord["status"],
  {
    label: string;
    tone: "neutral" | "recording" | "attention" | "working" | "ready" | "error";
  }
> = {
  idle: { label: "空闲", tone: "neutral" },
  detected: { label: "已检测", tone: "attention" },
  recording: { label: "录音中", tone: "recording" },
  paused: { label: "已暂停", tone: "attention" },
  recorded: { label: "待转写", tone: "attention" },
  transcribing: { label: "转写中", tone: "working" },
  finalizing: { label: "生成纪要中", tone: "working" },
  ready: { label: "已完成", tone: "ready" },
  failed: { label: "处理失败", tone: "error" },
};

const PROTOCOL_LABELS: Record<string, string> = {
  "openai-audio": "OpenAI / OpenRouter STT",
  "openai-multimodal": "Multimodal Audio",
  "foundry-speech": "Microsoft Foundry",
  "elevenlabs-realtime": "ElevenLabs Scribe",
};

const STYLE_ID = "termo-meeting-notes-main-style";

const STUDIO_BAR_WEIGHTS = [
  0.32, 0.46, 0.62, 0.78, 0.92, 1.0, 0.88, 0.74, 0.58, 0.48, 0.64, 0.82, 0.82, 0.64, 0.48, 0.58,
  0.74, 0.88, 1.0, 0.92, 0.78, 0.62, 0.46, 0.32,
];

function studioBarClass(paused: boolean, isMe: boolean): string {
  if (paused) return "mn-studio-bar mn-studio-bar-paused";
  return isMe ? "mn-studio-bar mn-studio-bar-me" : "mn-studio-bar mn-studio-bar-remote";
}

export function Page() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showKeyPopover, setShowKeyPopover] = useState(false);
  const keyField = useRef<HTMLInputElement>(null);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [waveTick, setWaveTick] = useState(0);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useInsertionEffect(() => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = styles;
    document.head.appendChild(style);
  }, []);

  const showToast = setToast;
  const { meetings, activeStatus, providerInfo, runAction, busy, loading, failed } = useMeetings(
    search,
    showToast,
  );
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!activeStatus) setConfirmingCancel(false);
  }, [activeStatus]);
  const isLiveStudio = activeStatus?.status === "recording";

  useEffect(() => {
    if (!isLiveStudio) return;
    const timer = window.setInterval(() => setWaveTick((n) => n + 1), 160);
    return () => window.clearInterval(timer);
  }, [isLiveStudio]);

  const selected = meetings.find((meeting) => meeting.id === selectedId) ?? meetings[0];
  const groupedMeetings = useMemo(() => {
    const groups: { label: string; items: MeetingRecord[] }[] = [];
    for (const meeting of meetings) {
      const label = dateGroupLabel(meeting.startedAt);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.items.push(meeting);
      else groups.push({ label, items: [meeting] });
    }
    return groups;
  }, [meetings]);

  const audioUrl = useRecording(selected);
  useEffect(() => {
    setDeletingId(null);
    setPlaying(false);
    setCurrentTimeSec(0);
    setAudioDurationSec(0);
    setPlaybackRate(1);
  }, [selected?.id]);
  function seekToMs(ms: number) {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    el.currentTime = Math.max(0, ms / 1000);
    void el.play().catch(() => {});
  }

  function togglePlay() {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }

  function cycleSpeed() {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length] ?? 1;
    setPlaybackRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  const isSelectedActive =
    selected &&
    activeStatus &&
    activeStatus.meetingId === selected.id &&
    (selected.status === "recording" || selected.status === "paused");

  return (
    <div className="mn-shell">
      <aside className="mn-rail" aria-label="会议记录列表">
        <div className="mn-rail-header">
          <h1 className="mn-rail-title">会议纪要</h1>
          <div className="mn-rail-header-actions">
            <button
              type="button"
              className={`mn-icon-btn ${showKeyPopover ? "mn-icon-btn-active" : ""}`}
              aria-label="语音转写凭据与模型配置"
              title="转写 API Key 配置"
              onClick={() => setShowKeyPopover((v) => !v)}
            >
              <KeyIcon />
              {providerInfo && !providerInfo.configured && <span className="mn-notify-dot" />}
            </button>
            {activeStatus ? (
              <button
                type="button"
                className="mn-btn mn-btn-sm mn-btn-destructive"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => backend.stop({ meetingId: activeStatus.meetingId }),
                    "已停止录音",
                  )
                }
              >
                停止录音
              </button>
            ) : (
              <button
                type="button"
                className="mn-btn mn-btn-sm mn-btn-primary"
                disabled={busy}
                onClick={() =>
                  void runAction(async () => {
                    const started = await backend.start();
                    setSearch("");
                    setSelectedId(started.id);
                  }, "已开始录音")
                }
              >
                <MicIcon size={12} />
                开始录音
              </button>
            )}
          </div>
        </div>

        <div className="mn-search-wrap">
          <span className="mn-search-icon">
            <SearchIcon />
          </span>
          <input
            type="search"
            className="mn-search-input"
            placeholder="搜索标题或逐字稿"
            aria-label="搜索会议记录"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="mn-search-clear"
              aria-label="清空搜索"
              onClick={() => setSearch("")}
            >
              ×
            </button>
          )}
        </div>

        {showKeyPopover && (
          <div className="mn-key-popover" role="region" aria-label="语音转写配置">
            <div className="mn-key-header">
              <span className="mn-key-title">语音转写 API Key</span>
              <span
                className={`mn-badge ${providerInfo?.configured ? "mn-badge-ready" : "mn-badge-attention"}`}
              >
                {providerInfo?.configured ? "已配置" : "未配置"}
              </span>
            </div>
            {providerInfo && (
              <select
                className="mn-input"
                aria-label="转写服务预设"
                value={providerInfo.preset}
                disabled={busy}
                onChange={(event) => {
                  const preset = event.currentTarget.value;
                  if (keyField.current) keyField.current.value = "";
                  runAction(() => settings.update("preset", preset));
                }}
              >
                <option value="custom">自定义服务</option>
                {ASR_PROVIDER_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            )}
            {providerInfo && (
              <div className="mn-key-meta">
                {providerInfo.origin ?? "请在扩展设置中填写转写服务地址"}
                <br />
                {PROTOCOL_LABELS[providerInfo.protocol] ?? providerInfo.protocol} ·{" "}
                {providerInfo.model} ·{" "}
                {providerInfo.timing === "realtime" ? "实时转写" : "手动确认"}
              </div>
            )}
            <form
              key={providerInfo?.origin}
              className="mn-key-row"
              onSubmit={(event) => {
                event.preventDefault();
                const input = keyField.current;
                if (busy || !input?.value.trim() || !providerInfo?.origin) return;
                const saving = backend.saveApiKey({
                  apiKey: input.value.trim(),
                  origin: providerInfo.origin,
                });
                input.value = "";
                void runAction(async () => {
                  await saving;
                  setShowKeyPopover(false);
                }, "API Key 已保存到系统钥匙串");
              }}
            >
              <input
                disabled={!providerInfo?.origin || busy}
                type="password"
                ref={keyField}
                required
                autoComplete="off"
                className="mn-input"
                placeholder={providerInfo?.configured ? "输入新 Key 以替换" : "粘贴 API Key"}
                aria-label="语音转写 API Key"
              />
              <button
                type="submit"
                className="mn-btn mn-btn-sm mn-btn-outline"
                disabled={busy || !providerInfo?.origin}
              >
                保存
              </button>
            </form>
          </div>
        )}

        <div className="mn-list" role="listbox" aria-label="历史会议">
          {meetings.length === 0 ? (
            <div className="mn-list-empty">{search ? "没有匹配的会议记录" : "暂无会议记录"}</div>
          ) : (
            groupedMeetings.map((group) => (
              <div key={group.label}>
                <div className="mn-group-label">{group.label}</div>
                {group.items.map((meeting) => {
                  const meta = STATUS_META[meeting.status];
                  const isSelected = meeting.id === selected?.id;
                  return (
                    <button
                      key={meeting.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-selected={isSelected}
                      className="mn-row"
                      onClick={() => setSelectedId(meeting.id)}
                    >
                      <div className="mn-row-top">
                        <span className={`mn-dot mn-dot-${meta.tone}`} />
                        <span className="mn-row-title">{meeting.notes?.title ?? "未命名会议"}</span>
                      </div>
                      <div className="mn-row-meta">
                        <span>{meta.label}</span>
                        <span>·</span>
                        <span>{formatDateTime(meeting.startedAt)}</span>
                        {meeting.durationMs > 0 && (
                          <>
                            <span>·</span>
                            <span>{formatDuration(meeting.durationMs)}</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </aside>

      <main className="mn-main">
        {loading && (
          <div className="mn-empty-stage" role="status">
            正在加载会议记录…
          </div>
        )}
        {failed && (
          <div className="mn-alert-error" role="alert">
            会议记录加载失败，正在重试。
          </div>
        )}
        {!loading && !failed && !selected && (
          <div className="mn-empty-stage">
            <div className="mn-empty-icon">
              <MicIcon size={22} />
            </div>
            <h2 className="mn-empty-title">{search ? "没有匹配的会议记录" : "还没有会议记录"}</h2>
            <p className="mn-empty-desc">
              {search
                ? "换个关键词，或清空搜索查看全部会议。"
                : "会议开始时可在悬浮窗录音，也可以在这里手动开始。"}
            </p>
            <button
              type="button"
              className="mn-btn mn-btn-primary"
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  const started = await backend.start();
                  setSelectedId(started.id);
                }, "已开始录音")
              }
            >
              <MicIcon size={13} />
              开始录音
            </button>
          </div>
        )}
        {selected && (
          <>
            <header className="mn-detail-header">
              <div className="mn-detail-heading">
                <h2 className="mn-detail-title">{selected.notes?.title ?? "未命名会议"}</h2>
                <div className="mn-detail-meta">
                  <span className={`mn-badge mn-badge-${STATUS_META[selected.status].tone}`}>
                    {STATUS_META[selected.status].label}
                  </span>
                  <span>{formatDateTime(selected.startedAt)}</span>
                  {selected.durationMs > 0 && <span>· {formatDuration(selected.durationMs)}</span>}
                  {selected.app && <span>· {selected.app}</span>}
                </div>
              </div>

              <div className="mn-detail-actions">
                {isSelectedActive && (
                  <>
                    <button
                      type="button"
                      className="mn-btn mn-btn-outline"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => (selected.status === "paused" ? backend.resume() : backend.pause()),
                          selected.status === "paused" ? "已恢复录音" : "已暂停录音",
                        )
                      }
                    >
                      {selected.status === "paused" ? "继续" : "暂停"}
                    </button>
                    <button
                      type="button"
                      className="mn-btn mn-btn-destructive"
                      disabled={busy}
                      onClick={() =>
                        void runAction(() => backend.stop({ meetingId: selected.id }), "已停止录音")
                      }
                    >
                      停止录音
                    </button>
                  </>
                )}

                {(selected.status === "ready" || selected.status === "failed") &&
                  selected.transcript.length > 0 && (
                    <button
                      type="button"
                      className="mn-btn mn-btn-outline"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => backend.regenerateNotes({ meetingId: selected.id }),
                          "已重新生成纪要",
                        )
                      }
                    >
                      重新生成
                    </button>
                  )}

                {selected.status !== "recording" && selected.status !== "paused" && (
                  <button
                    type="button"
                    className="mn-btn mn-btn-outline"
                    disabled={busy}
                    onClick={() =>
                      void runAction(async () => {
                        const md = await backend.exportMarkdown({
                          meetingId: selected.id,
                        });
                        const ok = await copyTextToClipboard(md);
                        if (!ok) throw new Error("当前环境不允许写入剪贴板，请手动复制");
                      }, "Markdown 已复制到剪贴板")
                    }
                  >
                    <CopyIcon />
                    复制 Markdown
                  </button>
                )}

                {!selected.audioDeleted &&
                  selected.audioChunks.length > 0 &&
                  ["ready", "failed", "recorded"].includes(selected.status) && (
                    <button
                      type="button"
                      className="mn-btn mn-btn-ghost-danger"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => backend.deleteAudio({ meetingId: selected.id }),
                          "原始音频已删除",
                        )
                      }
                    >
                      删除音频
                    </button>
                  )}
                {["recorded", "ready", "failed"].includes(selected.status) && (
                  <button
                    type="button"
                    className="mn-btn mn-btn-ghost-danger"
                    disabled={busy}
                    onClick={() => setDeletingId(selected.id)}
                  >
                    删除会议
                  </button>
                )}
              </div>
            </header>

            <div className="mn-detail-scroll">
              {deletingId === selected.id && (
                <section className="mn-confirm-card" role="alertdialog" aria-label="删除会议记录">
                  <div className="mn-confirm-copy">
                    <span className="mn-confirm-title">删除这场会议？</span>
                    <span className="mn-confirm-sub">
                      本机录音、逐字稿和纪要会一并删除。已创建的待办会保留。
                    </span>
                  </div>
                  <button
                    type="button"
                    className="mn-btn mn-btn-outline"
                    onClick={() => setDeletingId(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="mn-btn mn-btn-destructive"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () => backend.deleteMeeting({ meetingId: selected.id }),
                        "已删除会议",
                      )
                    }
                  >
                    确认删除
                  </button>
                </section>
              )}
              {isSelectedActive && activeStatus && (
                <section className="mn-studio" aria-label="实时录音控制台">
                  <div className="mn-studio-top">
                    <div className="mn-studio-clock-wrap">
                      <span
                        className={`mn-dot ${selected.status === "paused" ? "mn-dot-attention" : "mn-dot-recording"}`}
                      />
                      <span className="mn-studio-clock">
                        {formatTimestamp(activeStatus.elapsedMs)}
                      </span>
                      <span className="mn-studio-mode-pill">
                        {selected.timing === "realtime" ? "实时转写" : "手动录后转写"}
                      </span>
                    </div>
                    <div className="mn-detail-actions">
                      {confirmingCancel ? (
                        <>
                          <button
                            type="button"
                            className="mn-btn mn-btn-sm mn-btn-ghost"
                            disabled={busy}
                            onClick={() => setConfirmingCancel(false)}
                          >
                            保留录音
                          </button>
                          <button
                            type="button"
                            className="mn-btn mn-btn-sm mn-btn-ghost-danger"
                            disabled={busy}
                            onClick={() =>
                              void runAction(async () => {
                                await backend.cancel({ confirmed: true });
                                setConfirmingCancel(false);
                              }, "已取消并丢弃本次录音")
                            }
                          >
                            确认丢弃
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="mn-btn mn-btn-sm mn-btn-ghost-danger"
                          disabled={busy}
                          onClick={() =>
                            void runAction(async () => {
                              const res = await backend.cancel({ confirmed: false });
                              if (res.requiresConfirmation) {
                                setConfirmingCancel(true);
                                showToast("录音已超过 30 秒，请再次点击「确认丢弃」");
                              } else if (res.canceled) {
                                showToast("已取消本次录音");
                              }
                            })
                          }
                        >
                          取消并丢弃
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mn-studio-wave" aria-label="实时双轨波形">
                    {STUDIO_BAR_WEIGHTS.map((weight, idx) => {
                      const isMe = idx < 12;
                      const level = isMe ? activeStatus.levels.me : activeStatus.levels.remote;
                      const paused = selected.status === "paused";
                      const ambient = paused
                        ? 0
                        : 0.14 + 0.12 * Math.abs(Math.sin(waveTick * 0.5 + idx * 0.65));
                      const energy = paused ? 0.12 : Math.min(1, Math.max(ambient, level * 1.4));
                      const height = Math.round(4 + energy * weight * 28);
                      return (
                        <span
                          key={idx}
                          className={studioBarClass(paused, isMe)}
                          style={{ height }}
                        />
                      );
                    })}
                  </div>

                  <div className="mn-studio-tracks">
                    <div className="mn-track-legend">
                      <span className="mn-track-item">
                        <span className="mn-dot mn-dot-recording" style={{ animation: "none" }} />我
                        · 麦克风
                      </span>
                      <span className="mn-track-item">
                        <span className="mn-dot mn-dot-working" style={{ animation: "none" }} />
                        对方 · 系统音频
                      </span>
                    </div>
                    {activeStatus.silenceCountdownSec && (
                      <button
                        type="button"
                        className="mn-btn mn-btn-outline"
                        onClick={() =>
                          void runAction(() =>
                            backend.continueRecording({ meetingId: activeStatus.meetingId }),
                          )
                        }
                      >
                        {activeStatus.silenceCountdownSec} 秒后停止，继续录音
                      </button>
                    )}
                    {activeStatus.degradedReason && (
                      <span className="mn-badge mn-badge-attention">
                        单轨模式 · {activeStatus.degradedReason}
                      </span>
                    )}
                  </div>
                </section>
              )}

              {!selected.audioDeleted &&
                selected.audioChunks.length > 0 &&
                (selected.status === "recorded" || selected.status === "failed") && (
                  <section className="mn-confirm-card" aria-label="待确认转写">
                    <div className="mn-confirm-copy">
                      <span className="mn-confirm-title">
                        {selected.status === "failed"
                          ? "转写失败，原始录音已保留在本机"
                          : "录音已保存在本机，等待确认转写"}
                      </span>
                      <span className="mn-confirm-sub">
                        {selected.status === "failed"
                          ? `请检查转写服务配置（当前模型：${providerInfo?.model ?? "未配置"}）后重试转写。`
                          : `手动模式下录音阶段未上传任何音频。确认后将使用 ${providerInfo?.model ?? "已配置模型"} 进行整段转写并生成纪要。`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="mn-btn mn-btn-primary"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => backend.confirmTranscription({ meetingId: selected.id }),
                          selected.status === "failed"
                            ? "已重新发起转写与生成纪要"
                            : "已开始转写与生成纪要",
                        )
                      }
                    >
                      {selected.status === "failed" ? "重试转写并生成纪要" : "确认转写并生成纪要"}
                    </button>
                  </section>
                )}

              {selected.error && (
                <div className="mn-alert-error" role="alert">
                  {selected.error}
                </div>
              )}

              {selected.notes && (
                <>
                  <section className="mn-section">
                    <div className="mn-section-head">
                      <span className="mn-section-label">核心摘要</span>
                    </div>
                    <div className="mn-group-card">
                      <div className="mn-summary-body">{selected.notes.summary}</div>
                    </div>
                  </section>

                  {selected.notes.decisions.length > 0 && (
                    <section className="mn-section">
                      <div className="mn-section-head">
                        <span className="mn-section-label">
                          关键决议 · {selected.notes.decisions.length}
                        </span>
                      </div>
                      <div className="mn-group-card">
                        {selected.notes.decisions.map((decision, idx) => (
                          <div key={idx} className="mn-item-row">
                            <span className="mn-item-bullet" />
                            <span className="mn-item-text">{decision}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {selected.notes.actionItems.length > 0 && (
                    <section className="mn-section">
                      <div className="mn-section-head">
                        <span className="mn-section-label">
                          待办事项 · {selected.notes.actionItems.length}
                        </span>
                      </div>
                      <div className="mn-group-card">
                        {selected.notes.actionItems.map((item) => (
                          <div key={item.id} className="mn-item-row">
                            <span className="mn-item-bullet" />
                            <div className="mn-item-text">
                              {item.text}
                              {item.owner && <span className="mn-owner-chip">@{item.owner}</span>}
                            </div>
                            <button
                              type="button"
                              className="mn-btn mn-btn-sm mn-btn-ghost"
                              onClick={() => {
                                const text = item.owner
                                  ? `${item.text} (@${item.owner})`
                                  : item.text;
                                void copyTextToClipboard(text).then((ok) => {
                                  showToast(
                                    ok ? "已复制待办内容" : "当前环境不允许写入剪贴板，请手动复制",
                                  );
                                });
                              }}
                            >
                              复制
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}

              <section className="mn-section">
                <div className="mn-section-head">
                  <span className="mn-section-label">逐字稿 · {selected.transcript.length} 段</span>
                </div>
                {selected.transcript.length === 0 ? (
                  <div className="mn-empty-box">{emptyTranscriptHint(selected.status)}</div>
                ) : (
                  <div className="mn-group-card">
                    {selected.transcript.map((seg) => (
                      <div key={seg.id} className="mn-transcript-row">
                        <button
                          type="button"
                          className="mn-ts-btn"
                          title={audioUrl ? "点击跳转到该时间点播放" : undefined}
                          onClick={() => seekToMs(seg.startMs)}
                        >
                          {formatTimestamp(seg.startMs)}
                        </button>
                        <span
                          className={`mn-speaker-pill ${seg.speaker === "我" ? "mn-speaker-pill-me" : ""}`}
                        >
                          {seg.speaker}
                        </span>
                        <span className="mn-transcript-text">{seg.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {audioUrl && (
              <div className="mn-player" role="region" aria-label="会议录音回放">
                <audio
                  ref={audioRef}
                  src={audioUrl}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime)}
                  onLoadedMetadata={(e) => setAudioDurationSec(e.currentTarget.duration || 0)}
                >
                  <track kind="captions" />
                </audio>
                <button
                  type="button"
                  className="mn-player-btn"
                  aria-label={playing ? "暂停回放" : "播放录音"}
                  onClick={togglePlay}
                >
                  {playing ? <PauseIcon /> : <PlayIcon />}
                </button>
                <span className="mn-player-time">
                  {formatTimestamp(currentTimeSec * 1000)} /{" "}
                  {formatTimestamp(
                    (audioDurationSec > 0 ? audioDurationSec : selected.durationMs / 1000) * 1000,
                  )}
                </span>
                <input
                  type="range"
                  className="mn-player-range"
                  aria-label="播放进度"
                  min={0}
                  max={audioDurationSec > 0 ? audioDurationSec : 1}
                  step={0.1}
                  value={Math.min(currentTimeSec, audioDurationSec > 0 ? audioDurationSec : 1)}
                  onChange={(e) => {
                    const el = audioRef.current;
                    const next = Number(e.target.value);
                    if (el && Number.isFinite(next)) el.currentTime = next;
                    setCurrentTimeSec(next);
                  }}
                />
                <button
                  type="button"
                  className="mn-speed-btn"
                  aria-label="切换播放倍速"
                  onClick={cycleSpeed}
                >
                  {playbackRate}×
                </button>
              </div>
            )}
          </>
        )}

        {toast && (
          <div className="mn-toast" role="status">
            {toast}
          </div>
        )}
      </main>
    </div>
  );
}
