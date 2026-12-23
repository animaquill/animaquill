# AnimaQuill 开发说明

AI 为主、人工为辅的视频编辑器。没有后端、没有账号：项目是电脑上的文件夹，不能选文件夹的浏览器（Firefox）存在浏览器里；AI 助手连用户自己的 AI 服务：浏览器直连，不允许网页直连的服务由 `npx animaquill` 在本机转发（不保存 key 和内容），网页版连不了它们。这个仓库有静态网页版、本机版（`npx animaquill`）、命令行和本机 MCP。

给贡献者和在仓库里干活的 AI 工具看。

## 准则

跑得稳；能接住用户；功能好用；从长远看，按可持续、可扩展的技术方案打基座，不是能用就行。

## 命令

- `pnpm dev` 开发页，`pnpm start` 构建并启动本机版。
- `pnpm check` 类型、lint、格式、单元测试；`pnpm e2e` 浏览器测试。
- 全部单元测试（不只 `core` 的）都带着 `packages/core/src/declared.setup.ts`：核对每个命令只报声明过的错误代码、返回合乎 `result`。测试因此失败时，改命令的声明或命令本身。
- `pnpm vitest run <文件>` 单个测试；`pnpm test:perf` 量时间的测试（`*.perf.test.ts`，`check` 不跑，CI 跑）。
- 浏览器测试跑在开发页的构建上。已经开着 `pnpm dev` 时用它，改了代码不用重新构建。
- 出现 `Yjs was already imported`：依赖重新链接后 Vitest 留着旧路径，删掉 `node_modules/.vitest-cache`。

## 不能破的规矩

1. **用户的作品不能丢。** 写盘、撤销、合并、格式的改动都要有测试。
2. **改项目只走命令系统**（`packages/core/src/commands.ts`）：界面、AI、命令行、外部文件是同一条路。
3. **项目内容不可信。** 项目里的代码只在沙箱的来源里跑；ID 和路径不能指到项目外面。
4. **项目格式是公开的，要兼容。** 改格式必须升版本、写迁移、加一份 `fixtures/v<版本>`，已有的 fixtures 永远不改；同时改 `docs/project-format.md` 和 JSON Schema。见 `packages/schema/CLAUDE.md`。
   - 1.0.0 发布前的例外（发布时删掉这一条）：不升版本、不写迁移、可以改 fixtures，去掉的字段记进 `RETIRED`。
5. **预览和导出是同一条渲染路径**，每帧的结果只由时间和输入决定。
6. **包的依赖只能往下**，比如 `ui` 依赖 `host`，反过来不行。import 写完整的扩展名，Node.js 才能直接运行源码。
7. **界面文字只放 `packages/ui/src/i18n`，颜色、字号和圆角只用 `packages/ui/src/theme/tokens.css`。**
8. **依赖只用宽松许可证**，名单是 `packages/web/src/licenses.ts` 的 `ALLOWED`，不在里面构建会失败。
9. **仓库是公开的**：不提交密钥、服务器信息和个人数据；注释和文档不引用仓库外的文档，要说依据就把道理写出来。

## 去哪看

改哪个目录，先读那里的 `CLAUDE.md`：

- 命令、撤销、合并、问题：`packages/core`；项目格式：`packages/schema`、`docs/project-format.md`
- 画面和转场：`packages/render`；混音：`packages/audio`；场景：`packages/scene`、`docs/scene-runtime.md`
- 宿主接口和存储：`packages/host`
- 界面：`packages/ui`，另有 `src/chat`、`src/folder`、`src/timeline`、`src/local-ai/bridge`
- AI 的工具集和适配包：`packages/tools`、`docs/model-packs.md`；AI 助手：`packages/agent`
- 站点、响应头、许可清单：`packages/web`；`npx animaquill`、命令行、MCP：`packages/local`
