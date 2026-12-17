import type { MeetingRuntimeEvent } from "./types";

function positiveInteger(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isEvent(msg: Record<string, unknown>): boolean {
  switch (msg.event) {
    case "meeting_detected":
    case "meeting_ended":
      return (
        typeof msg.app === "string" &&
        positiveInteger(msg.pid) &&
        (msg.title == null || typeof msg.title === "string")
      );
    case "error":
      return typeof msg.message === "string";
  }
  if (typeof msg.sessionId !== "string") return false;
  switch (msg.event) {
    case "recording_started":
      return true;
    case "recording_stopped":
      return Number.isSafeInteger(msg.chunks);
    case "audio_chunk":
      return (
        (msg.track === "me" || msg.track === "remote") &&
        positiveInteger(msg.seq) &&
        typeof msg.path === "string" &&
        Number.isFinite(msg.rms) &&
        positiveInteger(msg.durationMs)
      );
    case "level":
      return Number.isFinite(msg.me) && Number.isFinite(msg.remote);
    case "degraded":
      return typeof msg.reason === "string";
    case "silence_timeout":
      return Number.isSafeInteger(msg.silenceMs);
    default:
      return false;
  }
}

export function decodeEvent(line: string): MeetingRuntimeEvent {
  const event = JSON.parse(line);
  if (!event || typeof event !== "object" || !isEvent(event))
    throw new Error("录音进程返回了无效事件");
  return event;
}
