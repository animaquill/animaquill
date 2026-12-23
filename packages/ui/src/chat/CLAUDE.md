# 聊天栏、AI 模型和适配包的界面

对话怎么跑、存什么在 `packages/agent`，工具在 `packages/tools`。

## 对话

- 每个对话记自己的模型和推理强度（`SavedChat.model`、`reasoning`）。没选过的用默认，第一条消息发出时定下，之后改默认不影响它；星标只改默认，换模型只影响这个对话。
- 模型停用或服务删了，发送前挡下（`modelOff`、`modelGone`）。
- 草稿按对话存在 `Host.windowMemory`（`drafts.ts`），没发出的再存一份到 `Host.unsent`，窗口没了以后新开的窗口接着写（别的窗口正开着的那个对话不抢）；发不出去、或服务在第一个字前就报错时，放回输入框。窗口记着自己开的是哪个对话。
- 一轮只在自己的东西变了时才重画（`TurnView` 是 `memo`，没变的轮由 `turnKept` 给回同一个对象）：几十轮的对话里全部跟着重画，一步要好几秒。轮里的部件要读对话、模型、撤销这些会变的东西，自己订阅，别指望上面重画；项目里各样东西的名字从 `useNames` 取。
- 跑的时候 Enter 是排队（`ChatSession.queue`），这一轮正常结束才发下一条。
- 对话列表的分组、搜索、标题在 `conversations.ts`。“从这里开新对话”是 `ChatSession.fork`：复制到那一轮之前，那句话放进新对话的输入框，项目不动。
- 第一轮后用同一个模型起短标题（`askModel`，设置 `autoTitle`，用户改过名的不再改）。浏览器测试的 `addAnthropic` 会关掉它（`noAutoTitle`），因为它会给假服务多发一个请求。
- 页面在后台时任务结束或 AI 提问，发浏览器通知、标题前加“●”（`Workbench.attention`）。

## 改动卡和撤销

- 一轮改了什么由工具说（`summary.ts` 的 `summaryOf`），`change-rows.ts` 的 `rowsOf` 把它并成行，再从撤销记录（`ProjectStore.partsOf`）补上每行、每个属性现在在不在、能不能单独退。切割算一处，只为腾地方变长的段落不算。
- “改了 N 处”只有这一种数法（`tallyOf`，要改的数用 `placesOf`）：改动卡、状态栏、操作历史、提示、工作过程、回到这一轮都从 `Workbench.changes`（`AiChanges`）取，别另外数。
- 字段名和值的说法在 `change-value.ts`，一行的字和读屏的一句话在 `change-line.ts`，界面是 `ChangeRows.tsx`（改动卡、要你允许的卡、操作历史共用）。
- Ctrl+Z 走 `workbench/latest.ts`（`LatestSteps`）：自己的和这个窗口里 AI 的按先后一起退，文件夹来的和别的窗口的不算。退的是 AI 才提示。
- 从卡上和操作历史撤 AI 的（`Workbench.takeBackPart`、`takeBackOrigin`）都经 `LatestSteps.acting`：那是人自己做的一步，下一次 Ctrl+Z 先把它做回来，做回来的排回原来的位置。新的撤销入口也要走这里，不直接调 `UndoKeeper`。
- 整轮的按钮撤还是重做看 `Workbench.undoStateOf`（有一处能撤就是撤），做的时候用 `UndoKeeper.takeBackAll`：重做把撤掉的全部做回来，不只最后一步。
- 同一处 AI 写过两次、只退了后一次时，这一行是 `partly`：显示项目里现在的值（`withNow`），两个按钮都给。

## 输入框（`ChatInput.tsx`）

- 是 `contenteditable="plaintext-only"`，值是文字加 Markdown 链接。插入的时间、选中的对象、代码行是不可拆的块，存和发给 AI 的写法是 `[标签](aq://…)`：地址的读写在 `@animaquill/tools` 的 `address.ts`，块和链接的互转在 `refs.ts`。
- 插块和删块走浏览器的编辑命令（`insertHTML`、`delete`），所以 Ctrl+Z 能撤。复制时另带 `text/x-animaquill-chat`，粘回来还是块。
- 块指的是什么、选中的是哪里（时间轴、关键帧、资源、代码行，以最后选的为准）、悬停高亮和点了去哪，在 `pointing.ts` 和 `Workbench.pointAt`、`goToRef`。回答里的 `aq:` 链接也显示成块（`Markdown` 的 `renderAppLink`）。
- 三个按钮的快捷键是可改的命令（`chat.insertTime`、`chat.insertSelection`、`chat.sendFrame`），作用在聊天栏。
- `/` 和 `@` 的选单在输入事件里就算出来，按键时再按当时的内容算一次（`flushSync`）。不能只等 `selectionchange`：忙的电脑上它比下一个键晚到，回车会把 `/` 发出去。

## 就地叫 AI（`inline/`）

- 对着编辑器里的东西弹一个小输入框（Ctrl+I，或右键第一组），发出去是对话里的普通消息，结果显示在它旁边。各处的菜单只加一行 `aiGroup`、`withAi`（`../workbench/ai-menu.ts`），菜单文字、引用、锚点都不在面板里写。时间轴画布上的菜单都经过 `useStageMenu`，指着什么在那里定。
- 新加一种能指给 AI 的东西，改 `targets.ts`（叫什么、引用）和 `anchors.ts`（在窗口哪里）。自己有引用和位置的用 `askAboutRefs`、`aiGroupOf`，例如预览里场景注册的物体（`overlay/PreviewMenu.tsx`，引用写成片段加 `property=object.<id>`）。属性的行写 `asksProperties`，两个数一行、多选时一起指。
- 框、排队、草稿、收成小点的逻辑在 `asks.ts`，不碰 DOM。草稿按对象存，等配模型的那句也留着，真发出去才清，否则刷新就丢了。
- 没结束的几句各有一条，同一个对象的也不合并、不丢，否则停不了也收不回。人删掉了对象，做完的那条马上收掉；AI 自己删的留着给撤销。
- 这一句到哪一步问 `ChatSession.askState(ticket)`，不另记一份。
- 片段拖到输入框靠 `clip-drag.ts` 在时间轴之前看指针（时间轴拿着指针捕获）。能接的框写 `data-ref-drop`。只认移动片段（`isMovingClips`），指针还在时间轴上时浮在上面的框不接，否则修剪、移动会被框抢走。
- Ctrl+I 说的是什么先看焦点（`subjectNow`）；命令面板、菜单开着时看它们打开前的焦点。

## 图片附件（`attachments.ts`）

- 跟草稿按对话存在窗口记忆里，只存引用。图片按 SHA-256 存在 `Host.chatImages`（浏览器里是单独的数据库 `animaquill-chat-images`），消息里存 `AttachedImage`（引用加给 AI 的那行说明）。
- 刚加的图在存好之前是 `working`，不让发；窗口记忆里先记下它的名字，存好之前页面没了或浏览器存不下，就标红说没存上（`unsaved`），不能悄悄少一张。发送和“到聊天栏里接着写”都先问 `holdsBack`。
- 截图用导出的渲染器（`Workbench.#shootFrame`），尺寸和压缩在 `shots.ts`。
- 模型参数里说看不了图（`image === false`）时发送前挡下（`noPictures`），没说时照发。
- 发送前再读一次草稿里的图，读不到就标红拦下（`ChatAttachments.verify`）。
- 清除对话时顺带删没人引用的图（`clearUnusedImages`）。

## AI 模型的设置

设置页是 `AiModelsPage.tsx`（服务列表、`ServiceDetail.tsx`、`AddService.tsx`）。测试连接（`testModel`）走和聊天一样的路，只发“只回 OK”。

- 第一次配置在聊天栏里做完（`setup/`），不开设置。`AiSettingsStore.connect` 一次做完拉列表、开推荐型号、存 key；没通就什么都不存，填过的留在框里。
- 自建服务的地址由 `completeBaseUrl` 补全协议头，多了少了 `/v1` 自己试。
- 设置里加了没动过的服务离开就删（`dropUntouched`）：留着的话，聊天栏只会说它缺 key。缺不缺 key 只用 `lacksKey` 判断。
- 请求走哪条路只在 `reach.ts` 的 `fetchOf` 里定：先从页面直接连（跟着用户的网络设置走），读不到才经 `npx animaquill` 的转发；预检就不过的那几家直接转发。转发只连 https 的公网域名，电脑上的 Ollama 这类只能直接连。
- 出错的原因由 `failure.ts` 的 `reasonOf` 定，每种一句话加一个出路。要访问国外的几家先说访问国外，再说 key。加新的种类时 `chat.failed.*`、`ai.testFailed.*` 和 `FailureCard` 的按钮一起加。

## 选适配包

- 逻辑在 `ChatSession.packOptions`（某个模型可选的包、推荐的、现在用的、是不是用户选的）和 `ChatSession.choosePack`（选一个，或清掉回到推荐的）。选择按模型名记在 `AiSettings.packFor`，到处是同一个。
- `"now"` 是从选模型的地方选的：开着的对话下一轮就换，聊天里写一行“改用适配包 X”。这个标记按模型名存在对话里（`SavedChat.repick`），刷新后仍然有效，直到有一条回答用上它。从设置里选的从新对话起。

## 装适配包（`packs.ts`、`github-packs.ts`）

- 装好的包存在宿主设置 `ai.packs`，按检查过的文件存，读出时再查一遍。记下安装时的工具集版本和默认写法的哈希（`defaultsOf`），留着更新前的两版给进行中的对话（`ModelPacks.versionOf`）。
- GitHub 上一个包一个仓库。地址不带 ref 时取最新的 `v` 版本标签（要和 `version` 一致）或默认分支。地址里的提交要在默认分支的历史里（`compare`）：别人分叉里的提交，用主仓库的名字也取得到。记下账号、仓库、提交、标签或分支。
- 查更新是 `ModelPacks.lookForUpdates`：打开适配包页时查，每个包 6 小时最多一次，结果按窗口记在 `WindowMemory`。
- README 安装时随包读。本机的存在 `KeptPack.readme`；GitHub 的不存，打开页面时按提交再取。

## 显示适配包：别人写的东西，不可信

- 包里的文字只当纯文字显示。
- README 只按 `markdown/readme-urls.ts` 的规则显示 Markdown：不渲染 HTML，链接只认 http(s) 和 mailto，仓库里的图片从装的提交取，别处的图片不显示、只给“在新标签页打开”。
- 标签是 `PackLabel`（“名字(来源)”，纯文字处用 `packLabel`）。来源一段永远完整、颜色更淡，“自动：”是界面加的。来源只从安装记录（`PackSource`，`originOf`）取，不信包自己说的：内置（只有代码里的内置包有）、GitHub 账号名（读出时只认 GitHub 账号的写法，提交只认 40 位）、本机。
- 更新时 GitHub 说的账号变了，算来源不同（`ownerMoved`）。同一账号两个仓库同名时加仓库名。

## 适配包的界面

- `ModelPacksSettings.tsx`：设置页，从“AI 模型”最下面的“高级”进，左边是包，右边是选中的包或安装的入口（GitHub 地址、本机文件夹、pack.json）。
- `model/ConversationInfo.tsx`：聊天里看和换这个对话的适配包，选项由 `model/packChoices.ts` 出。
- `PackInstall.tsx`：`usePackInstall`，读、查、安装对话框、卸载，设置页和包的页面共用。
- `PackDialog.tsx`：安装和更新，风险说明和守则提示在上，下面“改了什么”“介绍”两个页签。
- `PackViews.tsx`：一个包的页面，介绍、改了什么、对比、发给模型的全文。设置里推进一层（`SettingsPlace.pack`，面包屑跟着），聊天里经 `OpenPackView` 盖在整个聊天栏上，都有返回、Esc 返回。逻辑是 `previewOf`、`comparePacks`、`detailsOf`，对比复用更新时的 `textsChanges`，窄于 560 像素时按段上下排（`NarrowCompare`），字词差异由 `wordDiff.ts` 标出。
- `PackIntro.tsx`、`markdown/ReadmeBody.tsx`：README。

## 改编的代码

改编自 pi-web 的文件开头写着出处，许可全文在 `LICENSES/pi-web.txt`，移动或改写时留着那几行。
