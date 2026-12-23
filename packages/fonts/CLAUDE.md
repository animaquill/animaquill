# 自带的字体（fonts）

- 编号（`smiley-sans@1`）对应的文件永远不换：项目记着文件的哈希，换了就变样。加字、换新版就加一个编号。
- 依赖方向的最底层，不依赖别的包。
- `src/characters.ts`（每款有哪些字）大，只从 `@animaquill/fonts/characters` 引用，浏览器里只用 `import()`。
- 怎么重新生成、怎么发布见 README.md。
