import { Type, type Static } from "typebox";
import { Compile } from "typebox/compile";

const pid = Type.Integer({ minimum: 1, maximum: 2147483647 });
const labels = Type.Array(Type.String());
const application = Type.Object({
  pid,
  name: Type.String(),
  bundleId: Type.String(),
  inputPids: Type.Array(pid),
  outputPids: Type.Array(pid),
  windows: Type.Array(Type.Object({ titles: labels, hosts: labels, controls: labels })),
});
const sample = Type.Object({
  event: Type.Literal("activity"),
  sampledAtMs: Type.Integer({ minimum: 0 }),
  apps: Type.Array(application),
});
export const activity = Compile(sample);
export type Application = Static<typeof application>;
export type Activity = Static<typeof sample>;
