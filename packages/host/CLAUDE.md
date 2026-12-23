# 宿主接口（host）

- 宿主只提供存储和浏览器的能力，不要让它依赖 Yjs。保存的逻辑在 `ui/src/workbench/session.ts`。
- 加一种本机存储用单独的数据库（试改、没保存的代码、key、对话的图片都是），不升主数据库的版本：升了，开着的旧页面都写不了。
- AI 服务的 key 只放 `Host.keys`（单独的数据库），不进设置、项目和报告。
- 设置是所有窗口共享的，只放偏好，不放这个窗口正在做什么。窗口显示哪个项目由 `Host.address` 定，窗口自己的其他状态放 `Host.windowMemory`。整份写回的设置要用 `listen` 跟上其他窗口的改动。
- 文件夹项目的本机状态按本机编号（`FolderRecord.id`）存，不按项目 id：同一个项目可以有两份文件夹。
- 文件夹项目的日志只能随“从列表移除”删，`ProjectLibrary.remove` 要带 `folder`。
- 读文件夹不要用 `FileSystemDirectoryHandle.values()`：Chrome 不允许的名字（比如 `aux.js`、`~草稿.html`）它不列出来，也不报错，文件就无声丢了。
- 开始页的收藏、分组、最近打开（`Host.organizer`）存在这个浏览器里，不进项目。改了跑 `src/organizer.test.ts`。
- 没发出去的话（`Host.unsent`）存 localStorage，同步读写，页面关掉时不丢；旁边的文件（`Host.unsentFiles`）存单独的数据库 `animaquill-unsent`，14 天没人要就清掉。
