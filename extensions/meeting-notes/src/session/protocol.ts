import { activity, type Activity } from "../detection/signals";
import type { RecordingEvent } from "./types";

function positiveInteger(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isEvent(msg: Record<string, unknown>): boolean {
  switch (msg.event) {
    case "activity":
      return activity.Check(msg);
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

export function decodeEvent(line: string): RecordingEvent | Activity {
  const event = JSON.parse(line);
  if (!event || typeof event !== "object" || !isEvent(event))
    throw new Error("录音进程返回了无效事件");
  return event;
}
