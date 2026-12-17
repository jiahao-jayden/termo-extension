# 贡献扩展

在 `extensions/<id>/` 下创建扩展。使用小写短横线命名，保持目录名与 `package.json` 的 `termo.id` 一致。

- 每个扩展提交自己的 `package.json`、`bun.lock`、`tsconfig.json`、使用说明和变更记录。
- 实现放在 `src/`，按功能分目录。测试放在 `tests/`，构建工具放在 `scripts/`。有图标或截图时分别使用 `assets/` 和 `metadata/`。
- 扩展只依赖公开接口。使用 Termo 脚手架生成的 `termo.d.ts` 做类型检查，运行时由宿主提供 SDK。
- 在扩展目录运行 `bun install --frozen-lockfile`、`bun run typecheck`、`bun run test` 和 `bun run build`。测试用合成数据与本机模拟服务，禁止使用真实凭据、用户文件和采集设备。

一个 PR 尽量只修改一个扩展。说明行为变化、所需权限、外部服务和测试结果。仓库检查按变更目录运行，修改公共检查脚本时会检查全部扩展。
