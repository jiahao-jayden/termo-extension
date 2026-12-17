/// <reference path="../termo.d.ts" />
import type { ServerExtensionContext } from "@termo/extension/backend";
import { extensionContract } from "./contract";
import { getCount, incrementCount } from "./state";

export { getCount, incrementCount };

export function activate(ctx: ServerExtensionContext) {
  ctx.backend.handle(extensionContract, {
    status: () => ({ count: getCount(), title: "Starter Extension" }),
    increment: () => ({ count: incrementCount() }),
  });
  console.log(`[starter] 扩展后台已启动 (${ctx.installationId})`);
  return () => {
    console.log(`[starter] 扩展后台已停止 (${ctx.installationId})`);
  };
}
