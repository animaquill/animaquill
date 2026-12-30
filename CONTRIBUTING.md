# 参与贡献

## 现在欢迎什么

- **反馈问题和建议**：开 [Issue](https://github.com/animaquill/animaquill/issues/new/choose)，中文、English 都可以。安全问题不要开 Issue，见 [SECURITY.md](SECURITY.md)。
- **场景、效果、转场、模型适配包**：做成你自己的仓库分享，不用合进这里。适配包的写法见 [docs/model-packs.md](docs/model-packs.md)。
- **代码**：欢迎提 PR。改动大的先开 Issue 说说想法，免得白做。提交的代码按本仓库的 [AGPL-3.0](LICENSE) 授权，不用另外签协议。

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

每个包是做什么的、谁依赖谁，见 README 的[代码结构](README.md#代码结构)。

写代码的规矩在根目录的 [CLAUDE.md](CLAUDE.md) 和各包自己的 `CLAUDE.md` 里，对人和 AI 工具都适用。

## 许可

代码按 [AGPL-3.0](LICENSE)。依赖只用 MIT、Apache-2.0、BSD、MPL-2.0、ISC 这类许可证，不在允许名单（`packages/web/src/licenses.ts`）里的，构建会失败。
