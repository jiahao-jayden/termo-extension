# Termo Extensions

Termo 扩展源码集合。每个扩展独立管理依赖、测试和构建，使用 Termo 扩展 API 1。

| 扩展 | 功能 | 平台 |
| --- | --- | --- |
| [会议纪要](extensions/meeting-notes) | 本机双轨录音、语音转写、逐字稿和会议纪要 | macOS |

## 本地开发

安装 Node.js 24 和 Bun 1.4 后，进入需要修改的扩展目录。

```sh
cd extensions/meeting-notes
bun install --frozen-lockfile
bun run typecheck
bun run test
bun run build
```

构建结果位于扩展自己的 `dist/`。Termo 提供页面、后台和原生运行时。查看[贡献指南](CONTRIBUTING.md)了解如何添加新扩展。
