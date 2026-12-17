import {
  copyTextToClipboard,
  formatTimestamp,
  formatDuration,
  formatDateTime,
  dateGroupLabel,
  emptyTranscriptHint,
} from "./format";
import {
  Badge,
  Button,
  Dialog,
  DropdownMenu,
  EmptyState,
  Icon,
  List,
  ListItem,
  ScrollArea,
  SearchField,
  Sidebar,
  Slider,
  Spinner,
  SplitView,
  ToastProvider,
  toast,
} from "@termo/extension/ui";
import { ProviderSettings } from "./provider-settings";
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

const badgeTone = {
  recording: "error",
  attention: "warning",
  working: "info",
  ready: "success",
  error: "error",
  neutral: "secondary",
} as const;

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
  const [deletion, setDeletion] = useState<"audio" | "meeting" | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [waveTick, setWaveTick] = useState(0);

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

  const { meetings, activeStatus, providerInfo, providerFailed, runAction, busy, loading, failed } =
    useMeetings(search);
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
    setDeletion(null);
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

  function startRecording() {
    runAction(async () => {
      const started = await backend.start();
      setSearch("");
      setSelectedId(started.id);
    }, "已开始录音");
  }
  const sidebar = (
    <Sidebar
      title="会议纪要"
      actions={
        <>
          <ProviderSettings
            providerInfo={providerInfo}
            failed={providerFailed}
            busy={busy}
            runAction={runAction}
          />
          {activeStatus && !isSelectedActive && (
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() =>
                runAction(() => backend.stop({ meetingId: activeStatus.meetingId }), "已停止录音")
              }
            >
              停止录音
            </Button>
          )}
          {!activeStatus && (selected || search) && (
            <Button size="sm" disabled={busy} onClick={startRecording}>
              <Icon name="microphone" size={14} />
              开始录音
            </Button>
          )}
        </>
      }
      search={
        <SearchField
          aria-label="搜索会议记录"
          placeholder="搜索标题或逐字稿"
          value={search}
          onValueChange={setSearch}
        />
      }
    >
      <List aria-label="历史会议">
        {groupedMeetings.map((group) => (
          <div key={group.label}>
            <div className="mn-group-label">{group.label}</div>
            {group.items.map((meeting) => {
              const meta = STATUS_META[meeting.status];
              const isSelected = meeting.id === selected?.id;
              return (
                <ListItem
                  key={meeting.id}
                  selected={isSelected}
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
                </ListItem>
              );
            })}
          </div>
        ))}
      </List>
    </Sidebar>
  );
  return (
    <ToastProvider>
      <SplitView sidebar={sidebar}>
        {loading && <EmptyState title="正在加载会议记录…" icon={<Spinner />} />}
        {failed && (
          <EmptyState
            title="会议记录加载失败"
            description="正在重试…"
            icon={<Icon name="error" />}
          />
        )}
        {!loading && !failed && !selected && (
          <EmptyState
            title={search ? "没有匹配的会议记录" : "还没有会议记录"}
            icon={<Icon name={search ? "search" : "microphone"} size={22} />}
            description={
              search
                ? "换个关键词，或清空搜索查看全部会议。"
                : "会议开始时可在悬浮窗录音，也可以在这里手动开始。"
            }
          >
            {search && (
              <Button variant="outline" onClick={() => setSearch("")}>
                清空搜索
              </Button>
            )}
            {!search && !activeStatus && (
              <Button onClick={startRecording} disabled={busy}>
                <Icon name="microphone" size={14} />
                开始录音
              </Button>
            )}
          </EmptyState>
        )}
        {selected && (
          <>
            <header className="mn-detail-header">
              <div className="mn-detail-heading">
                <h2 className="mn-detail-title">{selected.notes?.title ?? "未命名会议"}</h2>
                <div className="mn-detail-meta">
                  <Badge variant={badgeTone[STATUS_META[selected.status].tone]}>
                    {STATUS_META[selected.status].label}
                  </Badge>
                  <span>{formatDateTime(selected.startedAt)}</span>
                  {selected.durationMs > 0 && <span>· {formatDuration(selected.durationMs)}</span>}
                  {selected.app && <span>· {selected.app}</span>}
                </div>
              </div>

              <div className="mn-detail-actions">
                {isSelectedActive && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => (selected.status === "paused" ? backend.resume() : backend.pause()),
                          selected.status === "paused" ? "已恢复录音" : "已暂停录音",
                        )
                      }
                    >
                      {selected.status === "paused" ? "继续" : "暂停"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() =>
                        void runAction(() => backend.stop({ meetingId: selected.id }), "已停止录音")
                      }
                    >
                      停止录音
                    </Button>
                  </>
                )}

                {(selected.status === "ready" || selected.status === "failed") &&
                  selected.transcript.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => backend.regenerateNotes({ meetingId: selected.id }),
                          "已重新生成纪要",
                        )
                      }
                    >
                      重新生成
                    </Button>
                  )}

                {selected.status !== "recording" && selected.status !== "paused" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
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
                    <Icon name="copy" size={14} />
                    复制 Markdown
                  </Button>
                )}

                {["recorded", "ready", "failed"].includes(selected.status) && (
                  <DropdownMenu
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="更多会议操作"
                        disabled={busy}
                      >
                        <Icon name="more" />
                      </Button>
                    }
                    items={[
                      ...(!selected.audioDeleted && selected.audioChunks.length > 0
                        ? [
                            {
                              id: "audio",
                              label: "删除音频",
                              destructive: true,
                              onClick: () => setDeletion("audio"),
                            },
                          ]
                        : []),
                      {
                        id: "meeting",
                        label: "删除会议",
                        destructive: true,
                        onClick: () => setDeletion("meeting"),
                      },
                    ]}
                  />
                )}
              </div>
            </header>
            <Dialog
              open={deletion !== null}
              onOpenChange={(open) => {
                if (!open) setDeletion(null);
              }}
              title={deletion === "audio" ? "删除原始音频？" : "删除这场会议？"}
              description={
                deletion === "audio"
                  ? "将无法再回放或重新转写，已有逐字稿和纪要会保留。"
                  : "本机录音、逐字稿和纪要会一并删除。已创建的待办会保留。"
              }
              actions={
                <>
                  <Button variant="outline" onClick={() => setDeletion(null)}>
                    取消
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busy || !deletion}
                    onClick={() => {
                      if (!deletion) return;
                      runAction(
                        async () => {
                          if (deletion === "audio")
                            await backend.deleteAudio({ meetingId: selected.id });
                          else await backend.deleteMeeting({ meetingId: selected.id });
                          setDeletion(null);
                        },
                        deletion === "audio" ? "原始音频已删除" : "已删除会议",
                      );
                    }}
                  >
                    确认删除
                  </Button>
                </>
              }
            />
            <ScrollArea className="mn-detail-viewport" contentClassName="mn-detail-scroll">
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
                      <Badge>{selected.timing === "realtime" ? "实时转写" : "手动录后转写"}</Badge>
                    </div>
                    <div className="mn-detail-actions">
                      {confirmingCancel ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => setConfirmingCancel(false)}
                          >
                            保留录音
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive-soft"
                            disabled={busy}
                            onClick={() =>
                              void runAction(async () => {
                                await backend.cancel({ confirmed: true });
                                setConfirmingCancel(false);
                              }, "已取消并丢弃本次录音")
                            }
                          >
                            确认丢弃
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive-soft"
                          disabled={busy}
                          onClick={() =>
                            void runAction(async () => {
                              const res = await backend.cancel({ confirmed: false });
                              if (res.requiresConfirmation) {
                                setConfirmingCancel(true);
                                toast("录音已超过 30 秒，请再次点击「确认丢弃」");
                              } else if (res.canceled) {
                                toast("已取消本次录音");
                              }
                            })
                          }
                        >
                          取消并丢弃
                        </Button>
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
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void runAction(() =>
                            backend.continueRecording({ meetingId: activeStatus.meetingId }),
                          )
                        }
                      >
                        {activeStatus.silenceCountdownSec} 秒后停止，继续录音
                      </Button>
                    )}
                    {activeStatus.degradedReason && (
                      <Badge variant="warning">单轨模式 · {activeStatus.degradedReason}</Badge>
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
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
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
                    </Button>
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
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                const text = item.owner
                                  ? `${item.text} (@${item.owner})`
                                  : item.text;
                                void copyTextToClipboard(text).then((ok) => {
                                  toast(
                                    ok ? "已复制待办内容" : "当前环境不允许写入剪贴板，请手动复制",
                                  );
                                });
                              }}
                            >
                              复制
                            </Button>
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
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={!audioUrl}
                          title={audioUrl ? "点击跳转到该时间点播放" : undefined}
                          onClick={() => seekToMs(seg.startMs)}
                        >
                          {formatTimestamp(seg.startMs)}
                        </Button>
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
            </ScrollArea>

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
                <Button
                  type="button"
                  size="icon"
                  aria-label={playing ? "暂停回放" : "播放录音"}
                  onClick={togglePlay}
                >
                  {playing ? <Icon name="pause" size={14} /> : <Icon name="play" size={14} />}
                </Button>
                <span className="mn-player-time">
                  {formatTimestamp(currentTimeSec * 1000)} /{" "}
                  {formatTimestamp(
                    (audioDurationSec > 0 ? audioDurationSec : selected.durationMs / 1000) * 1000,
                  )}
                </span>
                <Slider
                  className="mn-player-range"
                  aria-label="播放进度"
                  min={0}
                  max={audioDurationSec > 0 ? audioDurationSec : 1}
                  step={0.1}
                  value={Math.min(currentTimeSec, audioDurationSec > 0 ? audioDurationSec : 1)}
                  onValueChange={(next) => {
                    const el = audioRef.current;
                    if (el && Number.isFinite(next)) el.currentTime = next;
                    setCurrentTimeSec(next);
                  }}
                />
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  aria-label="切换播放倍速"
                  onClick={cycleSpeed}
                >
                  {playbackRate}×
                </Button>
              </div>
            )}
          </>
        )}
      </SplitView>
    </ToastProvider>
  );
}
