import type { Application } from "./signals";

type Client = { name: string; aliases: string[]; kind: "meeting" | "chat" | "browser" };

const clients: Client[] = [
  {
    name: "Zoom",
    kind: "meeting",
    aliases: ["zoom.us", "Zoom Workplace", "us.zoom.xos", "Zoom.exe"],
  },
  {
    name: "腾讯会议",
    kind: "meeting",
    aliases: ["TencentMeeting", "com.tencent.meeting", "wemeetapp.exe", "TencentMeeting.exe"],
  },
  {
    name: "VooV Meeting",
    kind: "meeting",
    aliases: ["com.tencent.tencentmeeting", "VooVMeeting.exe"],
  },
  {
    name: "Webex",
    kind: "meeting",
    aliases: [
      "Cisco Webex Meetings",
      "com.cisco.webexmeetingsapp",
      "CiscoCollabHost.exe",
      "webex.exe",
    ],
  },
  { name: "FaceTime", kind: "meeting", aliases: ["com.apple.FaceTime"] },
  { name: "GoTo Meeting", kind: "meeting", aliases: ["GoToMeeting", "g2mcomm.exe", "GoTo.exe"] },
  { name: "华为云会议", kind: "meeting", aliases: ["Huawei Cloud Meeting", "HwmMeeting.exe"] },
  {
    name: "Microsoft Teams",
    kind: "chat",
    aliases: ["Teams", "com.microsoft.teams", "com.microsoft.teams2", "ms-teams.exe", "Teams.exe"],
  },
  { name: "飞书", kind: "chat", aliases: ["Feishu", "com.electron.lark", "Feishu.exe"] },
  { name: "Lark", kind: "chat", aliases: ["com.larksuite.larkApp", "Lark.exe"] },
  { name: "钉钉", kind: "chat", aliases: ["DingTalk", "com.alibaba.DingTalkMac", "DingTalk.exe"] },
  { name: "企业微信", kind: "chat", aliases: ["WeCom", "com.tencent.WeWorkMac", "WXWork.exe"] },
  { name: "Slack", kind: "chat", aliases: ["com.tinyspeck.slackmacgap", "slack.exe"] },
  { name: "Discord", kind: "chat", aliases: ["com.hnc.Discord", "Discord.exe"] },
  {
    name: "微信",
    kind: "chat",
    aliases: ["WeChat", "com.tencent.xinWeChat", "Weixin.exe", "WeChat.exe"],
  },
  { name: "QQ", kind: "chat", aliases: ["com.tencent.qq", "QQ.exe"] },
  { name: "Telegram", kind: "chat", aliases: ["ru.keepcoder.Telegram", "Telegram.exe"] },
  { name: "WhatsApp", kind: "chat", aliases: ["net.whatsapp.WhatsApp", "WhatsApp.exe"] },
  {
    name: "Chrome",
    kind: "browser",
    aliases: ["Google Chrome", "com.google.Chrome", "chrome.exe"],
  },
  {
    name: "Edge",
    kind: "browser",
    aliases: ["Microsoft Edge", "com.microsoft.edgemac", "msedge.exe"],
  },
  { name: "Safari", kind: "browser", aliases: ["com.apple.Safari"] },
  { name: "Firefox", kind: "browser", aliases: ["org.mozilla.firefox", "firefox.exe"] },
  { name: "Arc", kind: "browser", aliases: ["company.thebrowser.Browser", "Arc.exe"] },
  { name: "Brave", kind: "browser", aliases: ["Brave Browser", "com.brave.Browser", "brave.exe"] },
  { name: "Vivaldi", kind: "browser", aliases: ["com.vivaldi.Vivaldi", "vivaldi.exe"] },
  { name: "Chromium", kind: "browser", aliases: ["org.chromium.Chromium", "chromium.exe"] },
];

const web = [
  {
    name: "Google Meet",
    hosts: ["meet.google.com"],
    titles: ["Google Meet", "Meet - ", "Meet – "],
  },
  {
    name: "Microsoft Teams",
    hosts: ["teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"],
    titles: ["Microsoft Teams"],
  },
  { name: "Zoom", hosts: ["zoom.us", "zoom.com"], titles: ["Zoom Meeting", "Zoom 会议"] },
  { name: "Webex", hosts: ["webex.com"], titles: ["Webex"] },
  { name: "Slack Huddle", hosts: ["app.slack.com"], titles: ["Slack Huddle"] },
  { name: "Discord", hosts: ["discord.com"], titles: ["Discord"] },
  { name: "Jitsi Meet", hosts: ["meet.jit.si"], titles: ["Jitsi Meet"] },
  { name: "BigBlueButton", hosts: ["bigbluebutton.org"], titles: ["BigBlueButton"] },
  { name: "GoTo Meeting", hosts: ["gotomeeting.com", "app.goto.com"], titles: ["GoTo Meeting"] },
  { name: "腾讯会议", hosts: ["meeting.tencent.com"], titles: ["腾讯会议"] },
  { name: "飞书", hosts: ["vc.feishu.cn"], titles: ["飞书视频会议"] },
  { name: "Lark", hosts: ["vc.larksuite.com"], titles: ["Lark Meetings"] },
];

const beforeCall = [
  "join now",
  "ask to join",
  "ready to join",
  "pre-join",
  "join meeting",
  "test microphone",
  "audio settings",
  "立即加入",
  "请求加入",
  "加入会议",
  "测试麦克风",
  "音频设置",
  "等待主持人",
];
const inCall = [
  "leave call",
  "end call",
  "hang up",
  "leave meeting",
  "end meeting",
  "leave huddle",
  "end huddle",
  "disconnect voice",
  "hangup-btn",
  "callControl_end",
  "zm.meeting.window.main",
  "挂断",
  "离开会议",
  "退出会议",
  "结束会议",
  "离开通话",
  "结束通话",
];
const markers = {
  hosts: web.flatMap((p) => p.hosts),
  titles: [...web.flatMap((p) => p.titles), ...beforeCall],
  controls: [...beforeCall, ...inCall],
};

const byAlias = new Map<string, Client>();
for (const client of clients)
  for (const alias of [client.name, ...client.aliases]) byAlias.set(alias.toLowerCase(), client);

export function watchRequest(names: string[]) {
  const apps = names.flatMap((name) => {
    const client = byAlias.get(name.toLowerCase());
    return client ? [client.name, ...client.aliases] : [name];
  });
  return { cmd: "watch", apps: [...new Set(apps)], markers };
}

export type Candidate = {
  app: string;
  pid: number;
  inputPids: number[];
  outputPids: number[];
  confidence: "high" | "medium";
  browser: boolean;
};

export function identify(source: Application): Candidate | undefined {
  const { pid, inputPids, outputPids, windows } = source;
  const client =
    byAlias.get(source.bundleId.toLowerCase()) ?? byAlias.get(source.name.toLowerCase());
  const name = client?.name ?? source.name;
  const browser = client?.kind === "browser";
  const input = inputPids.length > 0;
  const output = outputPids.length > 0;
  if (!input && !output) return;
  if (browser && outputPids.length > 1) return;
  const base = { pid, inputPids, outputPids, browser };
  const candidates = new Map<string, Candidate>();
  let preview = false;
  for (const window of windows) {
    const live = window.controls.some((control) => inCall.includes(control));
    if (
      !live &&
      [...window.titles, ...window.controls].some((label) => beforeCall.includes(label))
    ) {
      preview = true;
      continue;
    }
    if (!browser) {
      if (live) return { ...base, app: name, confidence: "high" };
      continue;
    }
    const titled = web.filter((platform) =>
      window.titles.some((title) => platform.titles.includes(title)),
    );
    const platforms = window.hosts.length
      ? web.filter((platform) => window.hosts.some((host) => platform.hosts.includes(host)))
      : titled;
    if (window.hosts.length && titled.some((platform) => !platforms.includes(platform))) continue;
    if (platforms.length > 1) continue;
    const platform = platforms[0];
    // A browser microphone alone also fires for dictation and device previews.
    const hasMeetingTitle = window.titles.some((title) =>
      ["Meet - ", "Meet – ", "Zoom Meeting", "Zoom 会议", "Slack Huddle"].includes(title),
    );
    if (!live && !(input && output && platform && hasMeetingTitle)) continue;
    const app = (platform?.name ?? "浏览器通话") + " · " + name;
    if (!candidates.has(app) || live)
      candidates.set(app, { ...base, app, confidence: live && platform ? "high" : "medium" });
  }
  if (browser) {
    if (candidates.size === 1) return candidates.values().next().value;
    return;
  }
  if (preview || !input || (client?.kind === "chat" && !output)) return;
  return { ...base, app: name, confidence: "medium" };
}
