# 时间轴

- 缩放、播放头、选中是窗口的状态，不进项目。
- 手势只改预览，松手才执行命令，一次拖动是一步撤销。手势和规则写在不碰 DOM 的 `TimelineEditor`（`editor.ts`）里，用单元测试盯住。
- 轨道锁定只在界面这层，方便人操作：命令、AI、文件导入和合并都不看锁定。锁定轨道的片段可以点选（看属性、复制），框选和全选不选它。
- 选中不等于能改：改片段的操作要走 `TimelineEditor` 的 `#changeable`，不要直接用选中集合。连带改到锁定轨道上的东西（切割时链接的片段）也由界面挡住，比如 `clip.split` 的 `keep`。
- 音量线在 `volume-line.ts`（不碰 DOM）和 `../keyframes/volume-lines.ts`（`ClipExtras`），加关键帧的修饰键只在 `ADD_KEY_MODIFIER` 一处。
- 命令怎么处理衔接转场见 `packages/core/CLAUDE.md`。
