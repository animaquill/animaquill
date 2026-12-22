# 参与贡献

## 现在欢迎什么

- **反馈问题和建议**：开 [Issue](https://github.com/animaquill/animaquill/issues/new/choose)，中文、English 都可以。安全问题不要开 Issue，见 [SECURITY.md](SECURITY.md)。
- **场景、效果、转场、模型适配包**：做成你自己的仓库分享，不受下面的限制。适配包的写法见 [docs/model-packs.md](docs/model-packs.md)。
- **代码**：暂时不合并外部代码。贡献者协议（CLA）准备好后开放，这里会说明怎么签。在那之前请先别花时间写 PR，写在 Issue 里更有用。

大家怎么相处见[行为准则](CODE_OF_CONDUCT.md)。

## 把项目跑起来

需要 Git、Node.js 26 和 pnpm 12（准确的版本在 `package.json` 的 `packageManager`）。

```bash
git clone https://github.com/animaquill/animaquill.git
cd animaquill
pnpm install
pnpm dev        # 开发页：http://localhost:5173
pnpm start      # 构建并启动，和 npx animaquill 一样
```

## 检查

```bash
pnpm check                          # 类型、lint、格式、单元测试
pnpm vitest run packages/core/src   # 只跑一个目录的单元测试
pnpm test:perf                      # 量时间的测试，机器闲着时跑

pnpm --filter @animaquill/ui exec playwright install chromium firefox   # 只要一次
pnpm e2e                            # 浏览器测试，很慢，CI 会跑
```

## 目录

| 目录                                                       | 内容                                        |
| ---------------------------------------------------------- | ------------------------------------------- |
| `packages/schema`                                          | 项目格式                                    |
| `packages/core`                                            | 文档模型、命令、撤销，不碰 DOM              |
| `packages/render`、`packages/audio`、`packages/media`      | 合成画面、混音、素材解码                    |
| `packages/scene`                                           | 场景运行时和它的沙箱                        |
| `packages/host`                                            | 编辑器向宿主要的接口，和浏览器里的实现      |
| `packages/tools`、`packages/agent`                         | AI 的工具集、浏览器里的 AI 助手             |
| `packages/ui`                                              | 编辑器界面                                  |
| `packages/web`                                             | 组装成网页应用：静态网页版                  |
| `packages/local`                                           | npm 包 `animaquill`：本机版、命令行、MCP    |
| `docs`                                                     | 使用说明，公开的格式                        |

写代码的规矩在根目录的 [CLAUDE.md](CLAUDE.md) 和各包自己的 `CLAUDE.md` 里，对人和 AI 工具都适用。

## 许可

代码按 [AGPL-3.0](LICENSE)。依赖只用 MIT、Apache-2.0、BSD、MPL-2.0、ISC 这类许可证，不在允许名单（`packages/web/src/licenses.ts`）里的，构建会失败。
