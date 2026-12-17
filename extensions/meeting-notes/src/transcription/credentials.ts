import { createHash } from "node:crypto";

export function credentialKey(endpoint: string) {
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
  return "asr-" + createHash("sha256").update(url.origin).digest("hex");
}
