import { Detector } from "../detection/detector";
import { watchRequest } from "../detection/platforms";
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { MeetingRuntimeAdapter } from "./manager";
import { decodeEvent } from "./protocol";
import type { MeetingRuntimeEvent } from "./types";

type Pending = {
  event: "recording_started" | "recording_stopped";
  sessionId: string;
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export function spawnMeetingRuntime(runtimeBin: string): {
  adapter: MeetingRuntimeAdapter;
  stop(): void;
} {
  const listeners = new Set<(event: MeetingRuntimeEvent) => void>();
  let child: ChildProcess | undefined;
  let pending: Pending | undefined;
  let watch: ReturnType<typeof watchRequest> | undefined;
  let detector = new Detector();

  function receive(event: MeetingRuntimeEvent) {
    if (pending && event.event === pending.event && event.sessionId === pending.sessionId) {
      clearTimeout(pending.timer);
      pending.resolve();
      pending = undefined;
      return;
    }
    if (event.event === "error" && pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(event.message));
      pending = undefined;
    }
    for (const listener of listeners) listener(event);
  }

  function ensureProcess() {
    if (child) return child;
    const proc = spawn(runtimeBin, ["meetingd"], { stdio: ["pipe", "pipe", "ignore"] });
    child = proc;
    detector = new Detector();
    function failed() {
      if (child !== proc) return;
      child = undefined;
      proc.kill();
      receive({ event: "error", message: "录音进程已断开" });
    }
    proc.once("error", failed);
    proc.stdin.once("error", failed);
    const rl = createInterface({ input: proc.stdout });
    void (async () => {
      for await (const line of rl) {
        if (proc !== child) break;
        const event = decodeEvent(line);
        if (event.event === "activity") {
          for (const change of detector.update(event)) receive(change);
        } else {
          receive(event);
        }
      }
    })().then(failed, failed);
    if (watch) proc.stdin.write(JSON.stringify(watch) + "\n");
    return proc;
  }

  function send(payload: Record<string, unknown>) {
    ensureProcess().stdin!.write(JSON.stringify(payload) + "\n");
  }

  function command(payload: { cmd: "startRecording" | "stopRecording"; sessionId: string }) {
    if (pending) return Promise.reject(new Error("上一条录音指令尚未完成"));
    const starting = payload.cmd === "startRecording";
    return new Promise<void>((resolve, reject) => {
      const proc = ensureProcess();
      const timer = setTimeout(
        () => {
          if (proc !== child) return;
          child = undefined;
          proc.kill();
          receive({ event: "error", message: "录音进程未在规定时间内响应" });
        },
        starting ? 65000 : 10000,
      );
      pending = {
        event: starting ? "recording_started" : "recording_stopped",
        sessionId: payload.sessionId,
        resolve,
        reject,
        timer,
      };
      send(payload);
    });
  }

  return {
    adapter: {
      async watch(apps) {
        watch = watchRequest(apps);
        detector = new Detector();
        if (child) send(watch);
        else ensureProcess();
      },
      startRecording: (input) => command({ cmd: "startRecording", ...input }),
      async pause(sessionId) {
        send({ cmd: "pause", sessionId });
      },
      async resume(sessionId) {
        send({ cmd: "resume", sessionId });
      },
      stopRecording: (sessionId) => command({ cmd: "stopRecording", sessionId }),
      onEvent(handler) {
        listeners.add(handler);
        return () => {
          listeners.delete(handler);
        };
      },
    },
    stop() {
      child?.kill();
      child = undefined;
      if (pending) {
        clearTimeout(pending.timer);
        pending.reject(new Error("录音进程已关闭"));
        pending = undefined;
      }
    },
  };
}
