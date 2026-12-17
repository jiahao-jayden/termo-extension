import { randomUUID } from "node:crypto";
import { Type } from "typebox";
import { Check } from "typebox/value";
import type { MeetingNotes, MeetingRecord } from "../session/types";

const response = Type.Object({
  title: Type.Optional(Type.String()),
  summary: Type.Optional(Type.String()),
  decisions: Type.Optional(Type.Array(Type.String())),
  actionItems: Type.Optional(
    Type.Array(Type.Object({ text: Type.String(), owner: Type.Optional(Type.String()) })),
  ),
});

export function parseNotesFromAgentOutput(
  raw: string,
  fallbackTitle: string,
  provider: string,
  now: number,
): MeetingNotes {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  if (cleaned.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(cleaned);
      if (!Check(response, parsed)) throw new Error("无效的会议纪要格式");
      return {
        title: parsed.title?.trim() || fallbackTitle,
        summary: parsed.summary?.trim() || cleaned,
        decisions: (parsed.decisions ?? []).map((d) => String(d).trim()).filter(Boolean),
        actionItems: (parsed.actionItems ?? [])
          .filter((item) => item?.text?.trim())
          .map((item) => ({
            id: randomUUID(),
            text: item.text.trim(),
            ...(item.owner?.trim() ? { owner: item.owner.trim() } : {}),
          })),
        generatedAt: now,
        provider,
      };
    } catch {
      // Fall through to plain text summary
    }
  }
  return {
    title: fallbackTitle,
    summary: raw.trim(),
    decisions: [],
    actionItems: [],
    generatedAt: now,
    provider,
  };
}

export function exportMeetingMarkdown(meeting: MeetingRecord): string {
  const title = meeting.notes?.title ?? (meeting.app ? `${meeting.app} 会议记录` : "会议记录");
  const lines: string[] = [`# ${title}`, ""];
  if (meeting.notes) {
    lines.push("## 核心摘要", "", meeting.notes.summary || "（无）", "");
    if (meeting.notes.decisions.length > 0) {
      lines.push("## 关键决议", "");
      for (const decision of meeting.notes.decisions) lines.push(`- ${decision}`);
      lines.push("");
    }
    if (meeting.notes.actionItems.length > 0) {
      lines.push("## 待办事项", "");
      for (const item of meeting.notes.actionItems) {
        const owner = item.owner ? ` (@${item.owner})` : "";
        lines.push(`- [ ] ${item.text}${owner}`);
      }
      lines.push("");
    }
  }
  if (meeting.transcript.length > 0) {
    lines.push("## 逐字稿", "");
    for (const seg of meeting.transcript) {
      const sec = Math.floor(seg.startMs / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      lines.push(`- **[${mm}:${ss}] ${seg.speaker}**：${seg.text}`);
    }
  }
  return lines.join("\n").trim() + "\n";
}
