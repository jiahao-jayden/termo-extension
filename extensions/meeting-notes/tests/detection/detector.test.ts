import { describe, expect, it } from "vitest";
import { Detector } from "../../src/detection/detector";
import { identify, watchRequest } from "../../src/detection/platforms";
import type { Application } from "../../src/detection/signals";
import { decodeEvent } from "../../src/session/protocol";
import manifest from "../../package.json";

function chrome(overrides: Partial<Application> = {}): Application {
  return {
    name: "Google Chrome",
    bundleId: "com.google.Chrome",
    pid: 51,
    inputPids: [52],
    outputPids: [53],
    windows: [],
    ...overrides,
  };
}
const meeting = chrome({
  windows: [{ titles: [], hosts: ["meet.google.com"], controls: ["leave call"] }],
});
const zoom = chrome({
  name: "zoom.us",
  bundleId: "us.zoom.xos",
  pid: 1,
  inputPids: [1],
  outputPids: [],
});
function sample(detector: Detector, sampledAtMs: number, ...apps: Application[]) {
  return detector.update({ event: "activity", sampledAtMs, apps });
}

describe("meeting signals", () => {
  it("expands only enabled names, including localized applications and user-specified names", () => {
    expect(watchRequest([]).apps).toEqual([]);
    const request = watchRequest(["zoom.us", "Custom App", "Edge"]);
    expect(request.apps).toContain("us.zoom.xos");
    expect(request.apps).toContain("msedge.exe");
    expect(request.apps).toContain("Custom App");
    expect(request.apps).not.toContain("chrome.exe");
    const defaults = watchRequest(manifest.termo.settings.watchedApps.default.split(","));
    expect(defaults.apps).toEqual(
      expect.arrayContaining([
        "com.google.Chrome",
        "com.electron.lark",
        "com.tencent.meeting",
        "Teams.exe",
      ]),
    );
    expect(defaults.markers.controls).toContain("挂断");
  });

  it("validates the protocol boundary and rejects malformed process identifiers", () => {
    const event = { event: "activity", sampledAtMs: 0, apps: [meeting] };
    expect(decodeEvent(JSON.stringify(event))).toEqual(event);
    for (const pid of [-1, 0, 2.5, 2147483648, "1"]) {
      expect(() =>
        decodeEvent(JSON.stringify({ ...event, apps: [chrome({ outputPids: [pid as number] })] })),
      ).toThrow();
    }
    expect(() =>
      decodeEvent(JSON.stringify({ event: "meeting_detected", app: "spoof", pid: 1 })),
    ).toThrow();
  });

  it.each([
    ["meet.google.com", "Google Meet"],
    ["zoom.us", "Zoom"],
    ["teams.live.com", "Microsoft Teams"],
    ["webex.com", "Webex"],
    ["meet.jit.si", "Jitsi Meet"],
    ["app.slack.com", "Slack Huddle"],
    ["discord.com", "Discord"],
    ["bigbluebutton.org", "BigBlueButton"],
    ["app.goto.com", "GoTo Meeting"],
    ["meeting.tencent.com", "腾讯会议"],
    ["vc.feishu.cn", "飞书"],
    ["vc.larksuite.com", "Lark"],
  ])("recognizes muted calls on %s using call controls and playback", (host, platform) => {
    const app = chrome({
      inputPids: [],
      windows: [{ hosts: [host], titles: [], controls: ["挂断"] }],
    });
    expect(identify(app)).toMatchObject({
      app: platform + " · Chrome",
      pid: 51,
      confidence: "high",
    });
  });

  it.each([
    ["ms-teams.exe", "Microsoft Teams"],
    ["com.tencent.meeting", "腾讯会议"],
    ["com.electron.lark", "飞书"],
    ["com.alibaba.DingTalkMac", "钉钉"],
    ["com.tencent.WeWorkMac", "企业微信"],
    ["com.apple.FaceTime", "FaceTime"],
    ["com.tencent.xinWeChat", "微信"],
    ["slack.exe", "Slack"],
    ["Discord.exe", "Discord"],
  ])("maps native identity %s to %s", (id, app) => {
    expect(identify(chrome({ name: id, bundleId: "" }))).toMatchObject({ app });
  });

  it("rejects prejoin, mic tests, dictation, voice messages and ordinary browser playback", () => {
    expect(identify(chrome())).toBeUndefined();
    expect(
      identify(
        chrome({
          windows: [{ hosts: ["meet.google.com"], titles: ["Google Meet"], controls: [] }],
        }),
      ),
    ).toBeUndefined();
    expect(
      identify(
        chrome({
          windows: [{ hosts: ["meet.google.com"], titles: ["Meet - "], controls: ["join now"] }],
        }),
      ),
    ).toBeUndefined();
    expect(
      identify({ ...zoom, windows: [{ hosts: [], titles: ["音频设置"], controls: [] }] }),
    ).toBeUndefined();
    expect(identify({ ...zoom, name: "Feishu", bundleId: "com.electron.lark" })).toBeUndefined();
    expect(
      identify(
        chrome({ inputPids: [], windows: [{ hosts: [], titles: ["Zoom Meeting"], controls: [] }] }),
      ),
    ).toBeUndefined();
  });

  it("keeps controls scoped to one window and avoids guessing between simultaneous platforms", () => {
    const other = { hosts: ["zoom.us"], titles: [], controls: ["leave meeting"] };
    expect(identify(chrome({ windows: [...meeting.windows, other] }))).toBeUndefined();
    expect(
      identify(
        chrome({ windows: [{ hosts: ["meet.google.com"], titles: [], controls: [] }, other] }),
      )?.app,
    ).toBe("Zoom · Chrome");
    expect(
      identify(chrome({ windows: [{ hosts: [], titles: ["Meet - "], controls: [] }] }))?.confidence,
    ).toBe("medium");
  });

  it("does not pick a playback process when browser attribution is ambiguous", () => {
    expect(identify({ ...meeting, outputPids: [53, 54] })).toBeUndefined();
    expect(
      identify(
        chrome({
          windows: [{ hosts: ["zoom.us"], titles: ["Google Meet"], controls: ["leave call"] }],
        }),
      ),
    ).toBeUndefined();
  });

  it("keeps the current prompt through mute but expires missing call evidence", () => {
    const d = new Detector();
    sample(d, 0, zoom);
    sample(d, 2500, zoom);
    expect(sample(d, 5000, zoom)).toMatchObject([{ event: "meeting_detected" }]);
    const muted = { ...zoom, inputPids: [], outputPids: [1] };
    expect(sample(d, 30000, muted)).toEqual([]);
    expect(sample(d, 125000, muted)).toMatchObject([{ event: "meeting_ended" }]);
  });

  it("debounces for five seconds, prefers call evidence to the first mic, and tracks helper changes", () => {
    const d = new Detector();
    expect(sample(d, 0, zoom)).toEqual([]);
    expect(sample(d, 2000)).toEqual([]);
    expect(sample(d, 3000, zoom, meeting)).toEqual([]);
    expect(sample(d, 6000, meeting, zoom)).toEqual([]);
    expect(sample(d, 8000, zoom, meeting)).toMatchObject([
      {
        event: "meeting_detected",
        app: "Google Meet · Chrome",
        pid: 51,
        inputPids: [52],
        outputPids: [53],
      },
    ]);
    expect(sample(d, 9000, { ...meeting, outputPids: [54] })).toMatchObject([
      { event: "meeting_updated", outputPids: [54] },
    ]);
    expect(sample(d, 11000)).toEqual([]);
    expect(sample(d, 16000, meeting)).toMatchObject([{ event: "meeting_updated" }]);
    expect(sample(d, 30000, chrome())).toEqual([]);
    expect(sample(d, 60000, chrome())).toEqual([]);
    expect(sample(d, 63000, meeting)).toEqual([]);
    expect(sample(d, 76999)).toEqual([]);
    expect(sample(d, 78000)).toEqual([
      { event: "meeting_ended", app: "Google Meet · Chrome", pid: 51 },
    ]);
    expect(sample(d, 79000)).toEqual([]);
  });

  it("does not turn a gap in polling into a five second meeting", () => {
    const d = new Detector();
    expect(sample(d, 0, meeting)).toEqual([]);
    expect(sample(d, 30000, meeting)).toEqual([]);
  });
});
