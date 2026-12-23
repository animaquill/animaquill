# AnimaQuill 自带的字体

字体文件、每款的许可证原文（全部是 SIL Open Font License 1.1）和名字的预览图在 `files/`，目录在 `src/catalog.ts`，每款有哪些字在 `src/characters.ts`（大，用到时才加载）。

- `npx animaquill` 带着这个包，断网也有全部字体；网页版按需从同一个网站的 `/fonts/` 下载。
- 文件直接放在 Git 里，克隆下来就能构建，不用装 fontTools，也不用联网。
- **编号（带版本，如 `smiley-sans@1`）对应的文件永远不换**：项目记着文件的哈希，换了就变样。要加字或换新版，在 `scripts/make.py` 里加一条新版本，旧的留着。
- 重新生成：`scripts/make.sh`（要 Docker 和网络）。原文件的地址和哈希写在 `scripts/make.py` 里，对不上就停；许可证不是 OFL 1.1、改过的字体用了许可证保留的名字，也会停。
- 改了 `files/` 就提高 `package.json` 的版本号：发布时先发这个包，再发 `animaquill`；这个包发不上去时，`animaquill` 自己带着字体发。

得意黑、霞鹜文楷的许可证保留了字体名，用的是官方原文件，一个字节没改；其余的转成了 WOFF2，思源黑体、思源宋体、霞鹜漫黑还只留了常用字（通用规范汉字表 8105 字、GB 2312，思源黑体再加 Big5 常用字）。
