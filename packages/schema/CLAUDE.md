# 项目格式（schema）

格式是公开的，用户的作品都存在里面。说明在 `docs/project-format.md`。

- 任何格式改动都要提高 `CURRENT_FORMAT_VERSION`，加一条迁移，再加一份 `fixtures/v<版本>`。`fixtures/` 里已有的版本永远不改：它们保证旧项目还能打开。1.0.0 发布前的例外见根目录的 `CLAUDE.md`。
- 去掉的字段记在 `core/src/structure.ts` 的 `RETIRED` 里，读 Yjs 文档时跳过；schema 用 `z.preprocess` 在校验前丢掉，读到不报错。
- 去掉的不只是一个字段时（片段的来源、转场、值），判断写在 `src/retired.ts`，读文件和读文档共用。只在读的时候丢：命令的参数照样严格，写了旧字段就报错。片段整个丢掉时，差异里对它的改动一起去掉；打开项目不提，从外面并进来的文件由 `retiredIn` 提一句。每一类在 `fixtures/retired/` 留一个旧项目。
- 格式保留、现在不起作用的字段写在格式文档的“保留的字段”一节，不给 AI：工具说明、手册和读出来的结果都不提（`tools/src/guide.test.ts` 的 `DOES_NOTHING`）。
- 改完运行 `pnpm --filter @animaquill/schema export-schema`，更新公开的 JSON Schema，再改 `docs/project-format.md`。
- 项目内容不可信：ID 和路径字段都要防止指到项目外面。
- 宿主里存的是 Yjs 文档，不是文件。第一次升级格式时，`ProjectSession`（`ui/src/workbench/session.ts`）也要迁移已保存的项目，现在它只拒绝比编辑器新的格式。
