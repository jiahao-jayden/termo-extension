import styles from "./style.css";
import { createBackendClient } from "@termo/extension/page";
import { useEffect, useInsertionEffect, useState } from "react";
import { meetingNotesContract } from "../../contract";
import { Check } from "typebox/value";
import { FloatingPanelSchema, type FloatingPanelViewState } from "../../contract";

const backend = createBackendClient(meetingNotesContract);

declare global {
  interface Window {
    __TERMO_PANEL_STATE__?: {
      mode?: string;
      state?: unknown;
    };
  }
}

const PANEL_STYLE_ID = "termo-meeting-notes-floating-style";

function formatTimer(ms = 0): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const s = String(totalSec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function isPanelState(value: unknown): value is FloatingPanelViewState {
  return Check(FloatingPanelSchema, value);
}

function initialViewState(): FloatingPanelViewState {
  const state = window.__TERMO_PANEL_STATE__?.state;
  return isPanelState(state) ? state : { mode: "detected" };
}

const BAR_WEIGHTS = [0.42, 0.68, 0.88, 1.0, 0.84, 0.62, 0.62, 0.84, 1.0, 0.88, 0.68, 0.42];

function waveBarClass(paused: boolean, isMe: boolean): string {
  if (paused) return "fp-wave-bar fp-wave-bar-paused";
  return isMe ? "fp-wave-bar fp-wave-bar-me" : "fp-wave-bar fp-wave-bar-remote";
}

function statusPillLabel(view: FloatingPanelViewState): string {
  if (view.mode === "processing") return "正在生成会议纪要…";
  if (view.mode === "ready") return view.title || "会议纪要已就绪";
  return view.error ?? "处理失败";
}

function WaveformBars({
  me,
  remote,
  paused,
  tick,
}: {
  me: number;
  remote: number;
  paused: boolean;
  tick: number;
}) {
  return (
    <div className="fp-wave" aria-label="双轨音频波形">
      {BAR_WEIGHTS.map((weight, idx) => {
        const isMe = idx < 6;
        const level = isMe ? me : remote;
        const ambient = paused ? 0 : 0.16 + 0.14 * Math.abs(Math.sin(tick * 0.55 + idx * 0.85));
        const energy = paused ? 0.12 : Math.min(1, Math.max(ambient, level * 1.45));
        const height = Math.round(3 + energy * weight * 17);
        return <span key={idx} className={waveBarClass(paused, isMe)} style={{ height }} />;
      })}
    </div>
  );
}

function PauseIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <rect x="2" y="1.5" width="3" height="9" rx="1" />
      <rect x="7" y="1.5" width="3" height="9" rx="1" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <path d="M3 1.8a.6.6 0 0 1 .9-.52l6.6 4.2a.6.6 0 0 1 0 1.04l-6.6 4.2A.6.6 0 0 1 3 10.2V1.8Z" />
    </svg>
  );
}

function StopSquareIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
      <rect x="1.5" y="1.5" width="7" height="7" rx="1.8" />
    </svg>
  );
}

function ChevronIcon({ up }: { up: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: up ? "rotate(180deg)" : undefined, transition: "transform 160ms ease" }}
      aria-hidden="true"
    >
      <path d="M2.75 4.5 6 7.75 9.25 4.5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M3 3l6 6M9 3 3 9" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5.5" y="2" width="5" height="8" rx="2.5" />
      <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0" />
      <path d="M8 12v2.2" />
    </svg>
  );
}

export function Page() {
  const [view, setView] = useState<FloatingPanelViewState>(initialViewState);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [tick, setTick] = useState(0);
  const [localExtraMs, setLocalExtraMs] = useState(0);

  useInsertionEffect(() => {
    if (document.getElementById(PANEL_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = PANEL_STYLE_ID;
    style.textContent = styles;
    document.head.appendChild(style);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const state: unknown = event.data?.state;
      if (!isPanelState(state)) return;
      setView(state);
      setLocalExtraMs(0);
      if (state.mode !== "recording" && state.mode !== "expanded") setConfirmCancel(false);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const isLiveRecording = (view.mode === "recording" || view.mode === "expanded") && !view.paused;

  useEffect(() => {
    if (!isLiveRecording) return;
    const waveTimer = window.setInterval(() => setTick((n) => n + 1), 160);
    const clockTimer = window.setInterval(() => setLocalExtraMs((ms) => ms + 1000), 1000);
    return () => {
      window.clearInterval(waveTimer);
      window.clearInterval(clockTimer);
    };
  }, [isLiveRecording]);

  const displayDurationMs = (view.durationMs ?? 0) + (isLiveRecording ? localExtraMs : 0);

  async function handleCancel() {
    const res = await backend.cancel({ confirmed: confirmCancel });
    if (res.requiresConfirmation) {
      setConfirmCancel(true);
    } else {
      setConfirmCancel(false);
    }
  }

  if (view.mode === "detected") {
    return (
      <div className="fp-root">
        <div className="fp-surface fp-pill" role="region" aria-label="检测到会议">
          <span className="fp-dot fp-dot-detected" />
          <span className="fp-label">
            {view.app ? `检测到 ${view.app}` : "检测到正在进行的会议"}
          </span>
          <div className="fp-controls fp-nodrag">
            <button
              type="button"
              className="fp-cta fp-cta-primary"
              onClick={() => void backend.start({ app: view.app })}
            >
              <MicIcon />
              开始录音
            </button>
            <button
              type="button"
              className="fp-icon-btn fp-icon-btn-ghost"
              aria-label="忽略本次会议"
              title="忽略"
              onClick={() => void backend.dismissDetected()}
            >
              <CloseIcon />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (view.mode === "recorded") {
    return (
      <div className="fp-root">
        <div className="fp-surface fp-pill" role="region" aria-label="录音已完成，待确认转写">
          <span className="fp-dot fp-dot-attention" />
          <span className="fp-label">录音已保存 · {formatTimer(view.durationMs)}</span>
          <div className="fp-controls fp-nodrag">
            <button
              type="button"
              className="fp-cta fp-cta-primary"
              onClick={() =>
                view.meetingId && void backend.confirmTranscription({ meetingId: view.meetingId })
              }
            >
              确认转写
            </button>
            <button
              type="button"
              className="fp-icon-btn fp-icon-btn-ghost"
              aria-label="打开会议纪要"
              title="打开主页面"
              onClick={() => void backend.openMain()}
            >
              <ChevronIcon up={false} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (view.mode === "processing" || view.mode === "ready" || view.mode === "failed") {
    const label = statusPillLabel(view);
    return (
      <div className="fp-root">
        <div className="fp-surface fp-pill" role="status">
          {view.mode === "processing" ? (
            <span className="fp-spinner" aria-hidden="true" />
          ) : (
            <span className={`fp-dot ${view.mode === "ready" ? "fp-dot-ready" : "fp-dot-error"}`} />
          )}
          <span className="fp-label">{label}</span>
          {view.mode !== "processing" && (
            <button
              type="button"
              className="fp-cta fp-cta-secondary fp-nodrag"
              onClick={() => void backend.openMain()}
            >
              查看纪要
            </button>
          )}
        </div>
      </div>
    );
  }

  if (view.silenceCountdownSec && view.meetingId) {
    const meetingId = view.meetingId;
    return (
      <div className="fp-root">
        <div className="fp-surface fp-pill" role="status">
          <span className="fp-dot fp-dot-attention" />
          <span className="fp-label">{view.silenceCountdownSec} 秒后自动停止</span>
          <div className="fp-controls fp-nodrag">
            <button
              type="button"
              className="fp-cta fp-cta-secondary"
              onClick={() => void backend.stop({ meetingId })}
            >
              停止
            </button>
            <button
              type="button"
              className="fp-cta fp-cta-primary"
              onClick={() => void backend.continueRecording({ meetingId })}
            >
              继续录音
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (confirmCancel) {
    return (
      <div className="fp-root">
        <div className="fp-surface fp-pill" role="alertdialog" aria-label="确认取消录音">
          <span className="fp-dot fp-dot-error" />
          <span className="fp-label">已录 {formatTimer(displayDurationMs)}，确认丢弃？</span>
          <div className="fp-controls fp-nodrag">
            <button
              type="button"
              className="fp-cta fp-cta-secondary"
              onClick={() => setConfirmCancel(false)}
            >
              继续
            </button>
            <button
              type="button"
              className="fp-cta fp-cta-danger"
              onClick={() => void handleCancel()}
            >
              丢弃
            </button>
          </div>
        </div>
      </div>
    );
  }

  const expanded = view.mode === "expanded";
  const paused = Boolean(view.paused);
  const meLevel = view.levels?.me ?? 0;
  const remoteLevel = view.levels?.remote ?? 0;

  const controlsBar = (
    <>
      <span className={`fp-dot ${paused ? "fp-dot-paused" : "fp-dot-recording"}`} />
      <span className="fp-timer">{formatTimer(displayDurationMs)}</span>
      <WaveformBars me={meLevel} remote={remoteLevel} paused={paused} tick={tick} />
      <div className="fp-controls fp-nodrag">
        <button
          type="button"
          className="fp-icon-btn"
          aria-label={paused ? "继续录音" : "暂停录音"}
          title={paused ? "继续" : "暂停"}
          onClick={() => void (paused ? backend.resume() : backend.pause())}
        >
          {paused ? <PlayIcon /> : <PauseIcon />}
        </button>
        <button
          type="button"
          className="fp-icon-btn fp-icon-btn-stop"
          aria-label="停止录音"
          title="停止"
          onClick={() => void backend.stop({ meetingId: view.meetingId })}
        >
          <StopSquareIcon />
        </button>
        <button
          type="button"
          className="fp-icon-btn"
          aria-label={expanded ? "收起逐字稿" : "展开实时逐字稿"}
          title={expanded ? "收起" : "展开"}
          onClick={() => void backend.toggleExpanded({ expanded: !expanded })}
        >
          <ChevronIcon up={expanded} />
        </button>
        <button
          type="button"
          className="fp-icon-btn fp-icon-btn-ghost fp-icon-btn-danger-ghost"
          aria-label="取消录音"
          title="取消"
          onClick={() => void handleCancel()}
        >
          <CloseIcon />
        </button>
      </div>
    </>
  );

  if (!expanded) {
    return (
      <div className="fp-root">
        <div className="fp-surface fp-pill" role="region" aria-label="会议录音控制">
          {controlsBar}
        </div>
      </div>
    );
  }

  return (
    <div className="fp-root">
      <div className="fp-surface fp-card" role="region" aria-label="会议实时逐字稿">
        <div className="fp-header-row">{controlsBar}</div>
        <div className="fp-divider" />
        <div className="fp-transcript">
          {view.recentSegments && view.recentSegments.length > 0 ? (
            view.recentSegments.map((seg) => (
              <div key={seg.id} className="fp-seg">
                <span className="fp-seg-speaker">{seg.speaker}</span>
                <span className="fp-seg-text">{seg.text}</span>
              </div>
            ))
          ) : (
            <div className="fp-empty-transcript">
              {view.timing === "manual"
                ? "手动转写模式，录完后确认开始转写。"
                : "正在等待会议语音…"}
            </div>
          )}
        </div>
        <div className="fp-footer fp-nodrag">
          {view.degradedReason ? (
            <span className="fp-degraded-chip" title={view.degradedReason}>
              单轨录音（{view.degradedReason}）
            </span>
          ) : (
            <span className="fp-sublabel">{view.app ? `${view.app} · 双轨采集` : "双轨采集"}</span>
          )}
          <button type="button" className="fp-link-btn" onClick={() => void backend.openMain()}>
            打开完整纪要 →
          </button>
        </div>
      </div>
    </div>
  );
}
