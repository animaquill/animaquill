# 安全问题 / Security

**请不要开公开的 Issue。** 在本仓库的 Security 页点 “Report a vulnerability”，或者直接打开[这个表单](https://github.com/animaquill/animaquill/security/advisories/new)，只有维护者看得到。我们会尽快处理，修好并发版后公开说明，你愿意的话署你的名字。

**Please do not open a public issue.** Use “Report a vulnerability” on the Security tab, or [this form](https://github.com/animaquill/animaquill/security/advisories/new). Only the maintainers see it. We will handle it as soon as we can, publish an advisory once a fixed version is out, and credit you if you like.

## 特别关心的

- 项目里的场景代码逃出沙箱，读到编辑器存的项目或 AI 服务的 key
- 打开别人的项目就执行了不该执行的东西，或者读写到项目文件夹以外
- `npx animaquill` 的本机服务器和 `animaquill mcp` 被别的网页、同一台电脑上的别的用户利用
- 项目里的内容借提示注入让 AI 做出越权的操作

## 支持的版本

只修最新的版本。

## 已经知道的限制

`npx animaquill` 没在运行时，这台电脑上占用同一个端口、回答 `animaquill.localhost` 的程序，能读到编辑器在浏览器里存的数据。所以不要在这个端口上运行别的网页服务器。
