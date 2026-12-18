import type { MeetingRuntimeEvent } from "../session/types";
import { identify, type Candidate } from "./platforms";
import type { Activity } from "./signals";

const startDelay = 5000;
const endDelay = 15000;
const continuityGrace = 120000;
const maximumSampleGap = 4000;

function same(a: Candidate, b: Candidate) {
  return a.pid === b.pid && a.app === b.app;
}

export class Detector {
  private pending?: { meeting: Candidate; since: number };
  private current?: { meeting: Candidate; lastSeen: number };
  private previousSample?: number;

  update({ apps, sampledAtMs: now }: Activity): MeetingRuntimeEvent[] {
    if (
      this.previousSample !== undefined &&
      (now < this.previousSample || now - this.previousSample > maximumSampleGap)
    )
      this.pending = undefined;
    this.previousSample = now;
    const candidates = apps
      .map(identify)
      .filter((candidate) => candidate !== undefined)
      .toSorted(
        (a, b) =>
          Number(b.confidence === "high") - Number(a.confidence === "high") || a.pid - b.pid,
      );
    if (this.current) {
      const { meeting, lastSeen } = this.current;
      const match = candidates.find((candidate) => same(candidate, meeting));
      if (match) {
        this.current = { meeting: match, lastSeen: now };
        if (
          match.outputPids.join() !== meeting.outputPids.join() ||
          match.inputPids.join() !== meeting.inputPids.join()
        )
          return [{ event: "meeting_updated", ...match }];
        return [];
      }
      // Missing controls after a tab switch or mute are weaker evidence than process exit.
      const source = apps.find((app) => app.pid === meeting.pid);
      const interrupted =
        source &&
        !source.windows.length &&
        (source.inputPids.length > 0 || source.outputPids.length > 0);
      if (now - lastSeen < (interrupted ? continuityGrace : endDelay)) return [];
      this.current = undefined;
      return [{ event: "meeting_ended", app: meeting.app, pid: meeting.pid }];
    }
    const next = candidates[0];
    if (!next) {
      this.pending = undefined;
      return [];
    }
    if (!this.pending || !same(next, this.pending.meeting)) {
      this.pending = { meeting: next, since: now };
      return [];
    }
    if (now - this.pending.since < startDelay) return [];
    this.pending = undefined;
    this.current = { meeting: next, lastSeen: now };
    return [{ event: "meeting_detected", ...next }];
  }
}
