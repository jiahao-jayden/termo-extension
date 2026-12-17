import { execFile } from "node:child_process";
import { createHash } from "node:crypto";

export function transcriptionCredential(
  runtime: string,
  profile: string,
  endpoint: string,
  action: "has" | "get" | { set: string },
) {
  const url = new URL(endpoint);
  if (
    url.protocol !== "https:" &&
    url.protocol !== "wss:" &&
    !(
      ["http:", "ws:"].includes(url.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  ) {
    throw new Error("转写服务需要安全连接或本机地址");
  }
  const scope = createHash("sha256")
    .update(JSON.stringify([profile, url.origin]))
    .digest("hex");
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      runtime,
      ["meetingd", "credential", typeof action === "string" ? action : "set", scope],
      { encoding: "utf8", timeout: 30000, maxBuffer: 8192 },
      (error, stdout) => {
        if (error) reject(new Error("无法访问系统钥匙串，请检查访问权限"));
        else resolve(stdout);
      },
    );
    child.stdin?.on("error", () => reject(new Error("无法写入系统钥匙串")));
    child.stdin?.end(typeof action === "string" ? undefined : action.set);
  });
}
