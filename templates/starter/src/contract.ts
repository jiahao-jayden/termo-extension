/// <reference path="../termo.d.ts" />
import { Type, defineContract } from "@termo/extension/contract";

export const extensionContract = defineContract({
  status: {
    output: Type.Object({ count: Type.Number(), title: Type.String() }),
  },
  increment: {
    output: Type.Object({ count: Type.Number() }),
  },
});
