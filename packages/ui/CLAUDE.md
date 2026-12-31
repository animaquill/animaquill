# 编辑器界面（ui）

不碰 DOM 的逻辑写成单独的类或纯函数，用单元测试盯住；组件只管显示。更细的规则在 `src/chat`、`src/folder`、`src/timeline`、`src/local-ai/bridge` 自己的 `CLAUDE.md`。

## 文字、颜色和控件

- 时间轴文字的大小（手柄、宽度、给 AI 的框）走 `src/text/sizes.ts` 的 `TextSizes`，用和画面同一份排版和字体，不要另量。
- 在画面上打字（`src/text/typing.ts` 的 `TextTyping`，画在 `overlay/TextTypingLayer.tsx`）：没打完的字不进项目也不进试改，预览、手柄都从 `withTyped` 叠上去，结束时一条 `clip.update`。它记着开始时的样子，写进去之前和现在的比：对方改了同一段就让人选，不静默覆盖。没选就去做别的走 `leave()`（要马上打字的 `leaveNow()`）：留下项目里的，打的字放进一条不会自己消失的通知，窗口里记着，刷新后还在。保存、关项目之前先 `typing.settle()`。属性里那一格打字也是它（`start` 的 `beside`），不要另做一份。
- 给文字换样子（文字面板、菜单、素材里的字体）都走 `src/text/actions.ts` 的 `TextActions`：改哪些由 `target` 定，选中字幕时默认是整条轨（`TimelineSnapshot.captionScope`，画面上拖字幕也照它，见 `overlay/binds.ts` 的 `trackBehind`）。加标题、加字幕（T、Shift+T、菜单、双击空处、样式格）也都走它的 `add`、`addCaption`，不要另写 `clip.add`；不带样式的当场加上、马上能打字，字体随打的字进项目；带样式的要等字体，等到时人已经在别处打字就不抢键盘（`watch`）。改完播放头停在字已经出来的那一帧，不然刚加的字看不见。
- 样式和动画格子的缩略图（`src/text/samples.ts`）是用画文字的同一套代码画的，字体没下载时只有 `SAMPLE_CHARACTERS` 里的字：格子上换字，先把字加进那里再重新生成。
- 输入法选字的过程（`composing`）里，Enter、Esc、方向键都归输入法；看不见的 textarea 的内容在选字时不能从外面改，改了候选就断。
- `@animaquill/render/text` 和 `@animaquill/fonts/characters`（每款有哪些字，大）只用 `import()`，不进首屏。
- 后加载的组件用 `app/lazy-part.tsx` 的 `lazyPart`，不用 `React.lazy`：断网或站点换了版本时，后者会把整个编辑器带崩。没有网络时也要能用的东西用 `loadLater` 登记，空闲时提前取。
- 界面文字都放在 `src/i18n`，不写在组件里。
- 颜色、字号和圆角只用 `src/theme/tokens.css` 的变量（`styles.test.ts` 查写死的）。新的颜色深色、浅色两套都给值（`tokens.test.ts` 查漏掉的和文字的对比度）；画面上和自带颜色上的东西用两套一样的（`--aq-on-picture` 这类）。
- 颜色按意思分工，不混用：`--aq-you` 是人选中、拖动、吸附的东西；`--aq-ai` 一组只给 AI 的标记和让 AI 开工的按钮；`--aq-now` 只给播放头和当前时间；`--aq-accent` 只给其他主按钮；菜单、下拉、命令面板里光标所在的那一行用 `--aq-highlight`；开着和选中的选项用 `--aq-on`、`--aq-bg-selected`。
- 按钮、开关、滑杆、数值框、下拉、标签、菜单、对话框这些用 `src/parts` 里的，什么时候用哪个见那里的 README，都摆在开发页的 `parts.html` 里。缺一种样子就加进公用的，不在面板里另写一份。
- 通知在右下角，和聊天的输入框、字幕列表同一个角：`app/clear-of.ts` 让它抬到它们上面，不挡打字和往里拖。
- 自己画的弹出菜单用 `parts/dismiss.ts` 的 `useDismiss` 关（Esc、点别处、滚轮、切到别的窗口）：只靠焦点离开，焦点没进去过的菜单就关不掉。焦点离开时问 `wentElsewhere`：场景的代码抢走键盘不算人离开，`KeyboardKeeper` 会还回来（每个跑场景的框架都要接一个）；也别用定时器事后看焦点在哪，还回来之前它会在空白处停几毫秒。鼠标打开时哪一项都不先亮，键盘打开才停在第一项（`opensOnFirst`）。
- 不是人当场要的焦点移动（面板载入、从别处选中）先问 `parts/in-use.ts` 的 `keyboardInUse`：人在菜单、对话框或输入框里就不拿走。聊天里等人回答的卡另有 `WaitCard.tsx` 的 `mayTakeFocus`：空着的聊天框例外，面板里开着浮层就不拿；盖住整个对话的新页面要标 `data-over-chat`。
- 字号用 `--aq-font-N`，跟着设置里的界面字号缩放。放字的行、按钮、输入框的固定高度写成 `calc(Npx * var(--aq-size-scale))`，“大”档跟着变高。
- 画布、代码编辑器这类只读一次变量的，用 `theme/watch.ts` 的 `onAppearanceChange` 在切换主题和字号时重读。

## 面板、对话框和按键

- dockview 只在 `src/dock` 里使用：这类关键依赖不进业务代码。
- 打开面板一律走 `LayoutController.openPanel`。放在哪由 `dock/placement.ts`（`placePanel`）先按 `PanelDefinition.among`（和哪些面板放在一起），再按大小标签（`sizes`，没写时按区域推）定；除了预览和代码，面板不会盖住预览，改了跑 `dock/placement.test.ts`。要和另一个面板对着用的写 `uncovers`（字幕和时间轴），不会开在它前面。竖排标签栏旁边的内容至少 `OPEN_MIN_WIDTH` 宽，再窄控件就切掉了。
- 布局预设在 `workbench/layouts.ts`，第一个是新用户看到的“创作”。`alone` 的面板（对话）独占一组，别的面板不往里放，保证它不被盖住；窗口窄时收成图标条的组和恢复原宽由 `dock/strips.ts` 算。独占的组悬停不展开（`TabStrips.peeks`），最小宽度是内容的下限加竖条，不能只写一边。内置布局的编号去掉或改名时，把旧编号的排布转成人自己的布局（`layout.ts` 的 `RETIRED_PRESET`），不要重置。
- 自带的转场、效果这些只在素材 › 内置里，不另开面板：视图菜单的那几项是打开素材并切到那一类（`BUILT_IN_PLACES`）。去掉一种面板时把它的类型写进 `RETIRED_PANELS`，存下的布局才恢复得了。
- 选中片段时把素材换成属性在 `workbench/follow-selection.ts`：只在两者同一组、而且人是在时间轴、关键帧或预览里点选的时候换，取消选中就换回来。从素材面板或 AI 加进来的片段虽然是选中的，也不换：人正在用素材面板。
- 只有人从视图菜单、命令面板、快捷键要的面板才把键盘放进去（`focus: true`）。键盘进到哪一组，那一组就是正在用的：`DockArea` 的 `followFocus` 自己核对，页面忙时 dockview 会漏掉，那个面板的快捷键就没反应。
- 对话框用 `Workbench.dialogs`，不要自己写弹窗。
- 界面上的操作是动作，改项目的是命令，两者不要混用。动作的按键只属于一个选项卡时写 `scope`。
- 接拖放的地方 `dragenter` 和 `dragover` 都要 `preventDefault`：浏览器按两者里最后来的那个决定接不接。页面在指针下变了（比如开始页读完列表）时，drop 之前只有 `dragenter`，没接住 drop 就不来，也没有任何提示。
- 编辑器准备好之前拖进来的由 `mountEditor` 记下（网页版更早由 `web/public/boot.js` 记下），准备好后接着打开。

## 项目的打开、保存和离开

- 保存的逻辑在 `workbench/session.ts`。切换项目走 `Workbench`，它会先处理没保存的改动。
- 打开项目的先后在 `workbench/opening.ts`（`ProjectOpening`）：读日志和撤销记录（`UndoKeeper`，文件夹并入前要读回）→ 文件夹对账 → 实时（`isLive`，`ToolActivity` 这时第一次看）。离开项目时先 `giveUp`：在确认之后、各部分关闭之前。改这些要跑 `workbench/opening*.test.ts`。
- 撤销重做的动作走 `workbench/latest.ts`（`LatestSteps`）：没保存的试改在前，然后自己的和这个窗口里 AI 的按先后退；改了几处、下一步叫什么问 `Workbench.changes`（`AiChanges`），见 `src/chat/CLAUDE.md`“改动卡和撤销”。
- 项目属性在 `src/project`，和设置共用弹窗外壳（`settings/shell.tsx`）。改项目的项只走命令（`ProjectEdits`，一项一步、能撤销）；会改画面的（剪辑帧率、画面的尺寸和比例、删画幅、锁定）先出确认框说清后果。
- 项目只读或锁定时，属性的每一格只读，只有标签能改：那是解锁的办法。
- 项目进出文件夹的界面在 `src/transfer`，怎么读写文件夹由宿主定（`Host.folders`）。导出时 `animaquill.json` 最后写，中途停下的文件夹就不会被当成项目。
- 导入也收下载的那份 zip（host 的 `unzip.ts` 把它读成一个 `SourceFolder`），之后走同一条路。
- 浏览器里的项目移到文件夹在 `src/folder/move.ts`：先写到新建的子文件夹（`animaquill.json` 最后写），读回来核对一致才记下“这个项目是这个文件夹”，之前哪一步停下，项目都原样留在浏览器里。仓库、日志、撤销记录和 `session.key` 都不换；同一个项目在别的窗口开着时，它们经 `Host.presence` 听到后接着用文件夹（`ProjectFolders.followMove`）。改了跑 `folder/move.test.ts`、`workbench/move-folders.test.ts` 和 `e2e/move-to-folder.spec.ts`。
- 提醒“只在浏览器里”的时机在 `start/keep-reminders.ts`：三个时机各说一次，不挡操作：过几秒自己收起（会盖住属性里的行，标题栏一直写着），存到文件夹就收起。
- 导入只产生新项目，走 `ProjectLibrary.receive`，完成前别人看不到，校验都在写入之前。
- 清单之外的文档坏了可以跳过，但要用户在对话框里同意（`ProjectFolder.lost`）。跳过后的内容重新走一遍 `readProject`，结果和健康的项目过同样的检查。

## 开始页

- 人说的那句话在 `start/ask.ts`（`StartAsk`，存在窗口记忆和 `Host.unsent` 里，文件存 `Host.unsentFiles`，关了页面再开也在，项目建成了才清空）。文件没存住的列在 `lost` 里，人重新选了才能开始。“开始做”走 `Workbench.startFromAsk`：建项目后先把话写进对话的草稿，再导入文件、换成带素材引用的话，有 AI 服务才发。哪一步没成，话都还在草稿里；人已经动过草稿就不替他发。`{ local: true }` 是交给这台电脑上的 AI 工具：照样建项目，话留在草稿里，不发。
- 新项目只能进对话框里写着的那个文件夹：`createNamed` 只认传进来的，放不进去就清空让人另选，不换成上一次的。
- 作品墙的排法在 `start/wall.ts`（`wallOf`）：封面按真实比例、不裁，排满每一行；竖屏的格子比画面宽（`least`），两边是它自己虚化的画面。示例和模板也这样排，每行高一些。
- 示例和模板来自网页版的 `/examples/index.json`；没有这份清单（比如开发页）就整块不显示。点开时整个项目的文件一起要（`folderOfExample`），不要改回读一个要一个：一部片子上百个小文件，服务器远的时候要等十几秒。

## 试改（改属性和关键帧）

- 控件改属性和关键帧都走 `PropertyWriter`，不要自己执行 `property.edit`。默认直接写进项目；设置里打开“先试改再保存”才先进试改（`core/src/trial.ts` 的 `Trial`，界面这层是 `properties/trial.ts` 的 `TrialSession`），没开时界面上不提试改。
- 试改是窗口自己的，不进 Yjs，别的窗口看不到，保存时合成一条命令。AI 从 `ToolHost.trying` 知道用户在试哪些值，写到这些属性时得到 `busy`（`tools/src/trying.ts`），否则保存会盖掉它的改动。
- 预览拿 `PropertyWriter.getPreviewed`，新的渲染计划带着它发。不要发完计划再补，否则合成器会先画一帧旧值。
- 撤销步骤只记自己改过的属性，撤销重做回到当时的样子；结构变化只改当前的试改，不改步骤。项目的撤销带走的试改，在同一步重做时回来，保存后也一样。
- 别的窗口和文件导入来的改动只有结果，`Trial` 只做有把握的判断，判断不了就不动值并提示。片段的开头、时长和 offset 都没变时，关键帧的移动不算时钟移动。
- 用不上的试改（片段不在了，或者关键帧落到时钟开始之前）搁置，不丢，也不算进“试改 N 处”，片段回来就接着用。上限 200 个属性，超过时清掉最早的并提示；放了 30 天的在打开项目时清掉；放弃全部时一起清掉。
- 本地存放是 `Host.trials`，一个窗口一个位置，位置记在 `WindowMemory`。保存时先等项目日志写完，再清本地记录。

## 属性面板

- 一行是什么、写什么在不碰 DOM 的 `properties/lines.ts`：位置、大小、锚点两个数一行、一个菱形，写一个轴的关键帧时另一个有动画的轴同时补上。
- 名字那一列通常只放得下四个字：组名说过的，行里不再说（“说到的词”里是“正在说的”）。单独出现的地方（撤销、AI 的改动、聊天里的引用）用 `fullNameOf`、`nameOfPath`，自己带上组名。
- 多选显示共有的属性，每个控件对全部片段写，拖动按各自的值加同样的差。菱形按每个片段离播放头最近的那一帧算，播放头在其中一个上就不动，否则它会在片段之间跳。
- 能一次选中几千个片段：一次动作只通知一回（`toggleAll`，不在循环里 `toggle`），管着很多片段的行等播放头停下才更新（`PropertyRows.subscribeFor`），`inspectSeveral` 的结果要记住。选中 2000 个按 U 曾经卡死页面，`follow-perf.spec.ts` 盯着。
- 播放头不在片段上照样能改：按片段里最近的一帧取值，写关键帧时由 `PropertyWriter` 先把播放头带过去。
- 片段叫什么用 `properties/names.ts` 的 `clipName`（名字规则在 core 的 `clipNameOf`），不要自己拼，否则时间轴、历史和 AI 说的不是同一个名字。改名的框只有 `timeline/ClipNameField.tsx` 一份。
- 选颜色只用 `color/ColorPicker.tsx` 的 `ColorField`、`ColorBubble`，不用浏览器自带的颜色框：它没有透明度，各系统也不一样。
- 从界面加的效果带看得见的初值（`timeline/effect-place.ts` 的 `STARTING_VALUES`）。`effect.add` 不带值时仍是格式的默认、不改变画面，AI 用的是这个。
- 抓画面中间拖是移动：锚点平时让开指针，按住 Alt 或键盘焦点在锚点那一行时才抓得到（`overlay/pick.ts` 的 `anchors`）。
- 画面上点到什么只由 `overlay/pick.ts` 定，菜单、问 AI、拖动都从它问，不另外算。亮什么，按下去抓的就是什么：名字牌（`framedBy`，放在哪由 `name-tag.ts` 的 `tagOf` 算，AI 标记的名字也是它）、光标和按下都从同一个 `Hit` 来，不要给其中一处另写条件。
  - 哪个片段：从前到后第一个“这一点上有东西”的，只由 `hasSomethingAt` 判断，选没选都一样。场景看它报上来的对象和它这一刻的画面（`Body.cover`，合成器缩成的小图，见 `packages/render/CLAUDE.md`），没有背景的文字看它的行，别的看整个框；指针周围几个像素里有就算有。小图只认这一刻的，还没来时按整个框算。选中的片段盖满画面，或者是个盖住大半个画面、大多空着的场景时（`isOpen`），看得见谁就是谁（`seenAt`）：前面有东西的先，自己空着的地方是后面的；只剩背景看得见时拖的还是它，点一下才选中背景。前面那层到处都有东西的（颗粒、暗角、整张图，`isAllOver`，画面过半有东西就算）不参与，否则选着的永远碰不到。别的都有看得见的框，在它的框里拖的是它，点一下才选中前面的。场景亮的框套在它画出来的东西外面（`Body.frame`，从小图算），小图来之前不亮，免得闪一下。
  - 场景里的哪个对象：按框来抓（`SceneElement.move`：只有一个 `move` 手柄、在框里），叠着时抓前面的。前后就是场景报上来的先后（`aq.object` 的 `zIndex`），碰没碰到按带圆角的框算（`bounds` 的第五个数，`round-frame.ts` 的 `isInRoundFrame`，画出来的框还是方的），都只碰到切掉的角时按整个框算；整个在赢的那个框里的小东西先，场景用 `zIndex` 说了它在后面的不先，那是被挡住了；框住整个片段的让给片段。
  - 指针下的场景一起先要来里面有什么和小图（`clipsToAsk`，最多 8 个，不看已经知道了哪些：看穿一个再问下一个会来回闪），指针不动、停下播放或换了帧也重新问；`SceneHandles` 按片段各记各的。
  - 按下时前面那个还不知道透不透明的（触摸，或者刚停下就按），等第一次挪动或松手再按起点挑（`Drag.waits`）；场景里有什么也是这时再看一次（`pickInside`，只挑里面的东西，不挑刚冒出来的手柄）。那时场景还没回话，拖动就停着不走，一回话从指针现在的地方接着走（`Drag.held`）；回话要两样都到才算：东西在哪，和它登记了哪些东西（`Body.isSilent`，后一样是另一条消息，可能晚到，少了它前一样读不懂，会当成里面什么都没有）；场景在那一点看着是空的，或者只看得见背景，没回完话也先等它（`isUnsure`），它可能说那里有东西，什么都没点中时也一样；点完、拖完了还没回话的，松手以后再算（`Late`），点在看着是空的地方，选中的当场就放开，不等；人又去做了别的（`#doing`，AI 做的不算）它就作废，按 Esc 或撤销先取消的也是它（`undoesFirst`，从看着是空的地方拖起的不算，撤销照常退一步）。都最多等半秒，然后照知道的算；拖的地方有场景还没有画面（`Body.isOpening`：正在打开，或者代码刚改过），就等到画出来再给半秒，否则拖走的是整个片段。代码跑不起来的场景不会回话，按整个框算，不等。
- 点了场景里的对象，属性选项卡翻到它那一组：`FieldFocus.ask({ clip, section })`，那一组自己展开、滚进来（`Section.tsx`）。
- 用键挪画面上的东西是 `overlay/nudge.ts` 的 `PositionNudge`：和拖动一样先只是预览，停一秒写成一步；别的按键、点击、离开项目和页面之前都先 `finish`，否则撤销会退错一步。
- 在画面上拖和用键挪的时候，属性和关键帧里的数字跟着走：都读 `PropertyWriter.getOnPicture()`（就是预览用的那份，`preview(edits, "picture")` 放进去的），不另算。面板里的控件自己拖的不进这一份，它们从拖之前的值算起，读到自己的预览会越加越多。`PropertyRows` 只重看被拖的那几个和跟着它们变的，别的留着。
- AI 改过的小点按行给（`app/AiDot.tsx` 的 `AiChangeDot` 收一行的 `cells`）：两个数一行时一个点，气泡里两个都写、一起撤。别给每个数各放一个，会叠在一起。

## 场景模板（`src/templates`）

- 凡是“新建场景”都走 `SceneTemplates.open(place)`，不要另做一个入口；放进去、选中、把光标送到第一个文字参数也都在 `SceneTemplates`。素材面板里点和拖的留在原地，不抢焦点。
- 换样子（`restyle.ts`）把一个场景的文件和参数一批换掉，同名参数留着，一步撤销；场景还有别的片段在用时另建一个场景。文件和模板原样不同就先问。
- 场景来自哪个模板只看 `scene.json` 的 `template`，不凭名字或代码猜。
- 模板的分组来自 `template.json`，在 `templates.ts` 排先后、在 `scenePicker.group` 起中文名；没见过的分组排在最后，要补名字。
- 自带的配乐和音效（素材面板“内置 › 声音”）在 `src/templates/sound-templates.ts`：项目里已有同一个没改过的模板声音就共用它，每一种只是片段上的 `param.mood`、`param.kind`；配乐和音效各占各的轨道。在属性里换一种时，片段名和长度在同一步里跟着换，长度被人改过就不动。
- 送光标到某个属性走 `FieldFocus`（`properties/field-focus.ts`）：格子还没画出来也行，画出来时才接。那一格还没打过字时标着 `data-untouched`，撤销键归项目。

## 手里拿着的（`workbench/hands.ts`）

- `Hands` 说人现在拖着、拧着、打着字的是哪些对象，AI 要改它们就等松手。画布上的拖动由各编辑器的 `heldObjects` 说；面板里的控件靠外面一层元素的 `holds`、`holdsProperties`（`data-holds`）说。新做的能改项目的面板和手势都要接上，否则 AI 会在人手底下改，松手时又被盖掉。
- 别的窗口的改动来源都是 `remote`，是谁改的随更新带来（`ProjectLog.append` 的 `by`，读出是 `ChangeRecord.from`）。它只用来说给人和 AI 听，不参与冲突和撤销的判断。
- 刷新后修订号作废：没告诉 AI 的改动按对话记在 `WindowMemory`，没载入的对话也接着往下记（`ChatSession`）。

## AI 在哪里（`workbench/ai-presence.ts`）

- AI 在看哪里、在改哪里、刚改过什么只有 `AiPresence` 一份：聊天和本机 MCP 报开始、调用、结束，时间轴、画面、属性和各个列表都从它画。写了哪里只以 `ProjectStore` 的改动为准：调用一开始就算“在改”，等用户同意、被拒时就说错了。
- 一次调用涉及谁由 `ai-touch.ts` 的 `touchedBy` 算，加了操作或工具在它的表驱动测试里补一行。
- 颜色只用 `--aq-ai` 一组：线用 `--aq-ai`，填底用 `--aq-ai-fill` 配 `--aq-on-ai`，画面上用 `--aq-overlay-ai`。

## 对着画面录音（`src/voice`）

- 逻辑在不碰 DOM 的 `recorder.ts`（`VoiceRecorder`）。麦克风和播放在同一个 `AudioContext` 上（`PlaybackAudio.context`），开始的那一帧由 `audio/src/take.ts` 的 `firstFrame` 按播放时钟、输入延迟和人的微调算出，`TakeTape` 切成首样本就在那一帧的一段（缺的补静音）：片段没有偏移，画面和声音才对得上。
- 录到的边录边写进单独的数据库（`Host.takes`，半秒一块），进了项目、日志存好才删。没进去的和录着时丢掉的（5 秒以上）合成一条不会自己消失的提示，人点了“不要了”才删；换项目时要放开锁，否则切回来就不再问。
- 录音跟着时间轴停：什么停了播放，什么就停录音；录着时别的操作挪不动播放头（`TimelineEditor.beginTake`）。
- 预览看不见了就停录、放开麦克风（`actions.ts`），不能在人看不见的时候听着。“重录”先确认现在能录才去掉上一条，上一条被改过就不算。
- 只有人能开麦克风，AI 没有这个工具。改了跑 `voice/recorder.test.ts` 和 `e2e/voice.spec.ts`。

## 代码和资源

- Monaco 只在 `code/monaco.ts` 里使用，这个文件只能用 `import()` 加载：静态引用它就进了首屏。
- 加载走 `code/load.ts`，它先单独加载界面文字。构建后 Monaco 的共享代码是单独的 chunk，比 `monaco.ts` 里的 import 先运行，文字放在那里编辑器就是英文，开发服务器上看不出来。
- 打开的文件和规则都在 `CodeDocuments`：代码保存时才走 `file.write`，不走试改。文件在别处变了，没改动就跟上，有改动就提示，用户没说之前不动。
- 改路径要走 `CodeDocuments.moving`，否则看起来是文件没了。
- 没保存的代码由 `CodeDrafts` 存到 `Host.drafts`，和试改一样一个窗口一个位置，写入用 `workbench/keeper.ts` 的 `PlaceKeeper`。找回时只回到选项卡里，不写项目；文件变了或没了按冲突处理，所以项目照常能打开。
- 素材面板是找东西、看东西、管东西的唯一地方：一边是项目里的，一边是编辑器自带的。自带的每一类在 `src/panels/BuiltInLibrary.tsx` 的 `CATEGORIES` 里占一行，里面没东西的类自己不出现；加新的一类只加一行，不另开面板。选中了什么、详情看的是哪一个在 `src/resources/library-state.ts`（`LibraryState`）：详情在属性栏显示，时间轴上一选中东西就让位（`Workbench.#followLibrary`）；普通点击是放上时间轴，不打开详情。
- 单独试听、试看都走 `src/audition/`：把一个素材、场景或声音做成只有一个片段的时间轴（`plan.ts`），画面用一个单独的合成器 iframe，声音用和预览一样的混音，不在编辑器页解视频，不动预览的播放头。同一时刻只有一个在响：都经过 `Workbench.audition`，它开播就停时间轴，时间轴开播就停它；只有鼠标停在场景卡片上自己动起来的例外（`play(true)`），它没声音，不停别的。卡片上放的离开那张卡就停（`src/resources/card-audition.ts`），卡片被搜掉、删掉也算离开。场景跑不了或者停了，都从 `PlayerSnapshot.stopped` 知道，用 `describeNotRunning` 说；指针停在卡片上的试播先问 `PreviewStatus.runsByItself`；人按播放的，只要这里能跑场景就跑（`ScreenLink.retry`）。试播的项目带着原来全部的时间轴（`plan.ts`）：片段给场景的参数会算进它的修订，少了就成了另一个场景，在预览里卡死过、把页面带崩过的都认不出来。跑场景的来源从 `Workbench.auditionOrigins` 拿，别和预览、别的试播挤在一个上。
- 时间轴上场景的小图固定在一个来源上跑（`src/audition/origins.ts` 的 `pictureOrigin`），别的合成器和代码声音把它排到最后：试看靠 `AuditionOrigins` 的顺序，其余的靠 `SceneSetup.last`。整条时间轴的场景都在那个进程里过一遍，它会涨到几百 MB，里面一个页都不剩了浏览器才收走；有别的场景住进去，就一直占着。
- 文件不管从哪儿进来（导入、拖、粘贴、从网页拖图），都走 `MediaLibrary.importBatch`，一批只出一份 `ImportReport`，由 `import-report.ts` 说成一句话；读不了的原因在 `packages/media/src/unreadable.ts`（`Unreadable`）分，加一种原因要同时给它一句话。
- 转场、效果列表的小图是当前片段的画面（`src/resources/current-pictures.ts`，另开一个看不见的合成器画一次）：效果和入、出转场用 `clip`，只有衔接转场用 `from`、`to`。列表不在页面上时不画。素材里场景的小图是 `ClipPictures.stripOfScene`，和时间轴片段的画面同一个合成器排队，时间轴的先画。都等预览起来再画（`PreviewStatus.isComingUp`），不然播放头那里的场景同时开两遍，预览反而出得晚；加一种不急的小图，也照着等。
- `ClipPictures` 画场景时缺文件的小图只显示、不存进浏览器，文件来了（`fileCame`）重画；画的过程里文件换过的那张不用，停手后再画。键只说场景要哪些文件，不说画的时候它们在不在。合成器要的文件由 `ClipPictures` 给：照开画时的状态拿，画完核对的就是这几个，不让合成器自己去 `projects.media` 找（项目这时可能已经改了，按哈希找不到路径）。
- 小图走 `drawSoon` 一张一张画，着色器用不等编译的 `Shaders({ patient: true })`，不能卡住界面。
- 拖着转场或效果停在时间轴上时，预览画的是试算出来的项目（`TimelineEditor.tried`，`dryRun`），松手才写。
- “代码”选项卡的面板类型是 `code`，存下的布局按它认，不要改。里面的标签由 `resources/pages.ts`（`ResourcePages`）排：代码文件跟着 `CodeDocuments`，另外还有两个版本对照的页。打开代码走 `Workbench.showCode`，打开资源走 `Workbench.openResource`。
- 导入的图片是什么格式按文件内容认（`media/src/picture-format.ts`），不看扩展名和系统给的类型：两者都常常不对。

## 字幕面板（`src/captions`）

- 逻辑在不碰 DOM 的 `editor.ts`（`CaptionEditor`）。正在打的字先在它手里，离开那一行、存盘或面板收起时才写成一步；`mount.tsx` 存盘前要调它的 `commit`，否则最后那句会丢。
- 打字时这条被 AI 或别处改了、删了，不替人决定：留着打的字，用通知给出另一个。新加的一行说了话才进项目。
- 只有手边的那一行有真的输入框，别的行是文字：几千条时排版的代价全在输入框上。要把键盘放进某一行走 `goTo`，不要自己找 `textarea`。
- SRT、VTT 不是素材：`Workbench` 先挑出来给 `CaptionFiles`，剩下的才进 `MediaLibrary.importBatch`。新加导入的入口也走 `Workbench` 的那几个方法。

## 问题

- 模型在 `core/src/problems/`。`ProblemList` 是外面一层，只管文字（`problems/words.ts`，按代码出中文）、跳转和宿主自己的动作。
- 场景的问题跟着场景的 `revision` 走，新版本一接管就清掉旧的。通知只说一个版本的第一个问题，问题选项卡开着时不说。
- 会让这次的成片不一样的由 `outputProblems`（`problems/output.ts`）挑出。导出对话框把它们列成一行（`export/issues.ts`），能点过去，不再另问；只有声音会爆的在开始前停下来问，接着导出和重试不再问。

## 导出

- 对话框的状态和规则都在不碰 DOM 的 `export/setup.ts`（`ExportSetup`），组件只画。
- 成片的尺寸、帧率、比例不同时怎么放由 core 的 `outputPlan` 改渲染计划得到，预览、抽样、封面、导出都从这一份画，不要另写缩放或裁切。
- 字幕进不进画面、要不要另存 SRT 是 `ExportRequest.captions`，不写就是进画面。画的计划一律用 `export/captions.ts` 的 `captionedPlan`，否则对话框、抽样和成片会不一样。
- 人用 `VideoExport.start()`，AI 用 `add()`，走同一条队列。AI 只看得见、停得了自己发起的（`export/ai-exports.ts`），不覆盖已有的文件。
- AI 等导出只等结果：任务一停就返回，也不占本机 MCP 的调用队列（`exportsOfTask`），否则取消也进不来。
- 响度先用同一个混音引擎把整段量一遍，增益写进混音计划（`louderMix`，在主输出的限幅之前），不对混好的样本再处理。增益和响度不是一直一比一：限幅在原来的混音里或者调完以后会压时，要按调过的混音再量、再修正，否则压着峰值的歌调轻以后会偏响。这些都在 `export/loudness.ts` 的 `fitLoudness`，导出和导出前的检查都从它拿，不要另算。
- 导出途中显卡断开（`graphics-lost`）：`VideoExport` 退回存点、设置不变接着编，五次没有进展才换处理器，最后一次。“这台电脑的显卡不能编码”（记 30 天）只在处理器编过了显卡连着断三次以上的那一处才记；刚断开过时编码器失败、WebGL 没有，都不记也不算断。
- 没有在编码时 `ExportCompositor` 自己重开一页再问，调用的一方不用管。只有 `encodeFrame` 把 WebGL 没有照原样说成 `graphics`，用它的要自己看 `pageGraphics.isUnsure`，或者套 `withoutBlame`。
- 做代理途中断开（`proxy/proxies.ts`）：整份不要，换新文件从头再做，最多三次，第三次编和解都用处理器；它做成了，项目关掉之前后面的都这样。别处要在 worker 里用画布、视频编解码做出东西存下来，也带一个 `GraphicsWatch`，交出去之前看一眼：断开以后画出来的是黑的，不报错。
- 场景代码出错不会让帧失败（画面停在原来那张），所以导出、检查和对话框的合成器都要接 `heard`（`earsFor`），记进 `export/scene-troubles.ts`。
- 浏览器测试里点了“导出”，开小窗的那几十毫秒里别的框架写给编辑器的消息会丢：Playwright 接上每个新窗口之前按住它，这时整个页面不派发事件（人用的浏览器不会）。片子里有代码生成的声音时，先等它生成好再导出，不然导出可能一直停在“正在生成要用到的声音”。

## 封面和开始页

- 封面由 `export/cover.ts`（`CoverMaker`）用一个单独的、看不见的导出合成器渲主时间轴的一帧。`unseen` 是淡到看不出来（不透明度千分之一）、留在屏幕角上：藏起来的场景不绘制，全透明的过几帧就只剩一秒一帧。导出、播放或对话框一开始就让路（`yieldNow`）。
- 渲图的函数要在第一次等待之前取好素材：离开项目时项目随后就关了。
- 封面存进 `Host.covers`，按本机编号，不进项目、不进撤销；开始页由 `start/covers.ts`（`StartCovers`）读。
- 用户自己设的封面（`start/cover-choice.ts`）记成 `ProjectCover.chosen`。编辑器生成的经 `CoverStore.made` 存进去时不盖掉它，放进 `auto` 留着，“恢复自动封面”换回来。
- 收藏、分组、最近打开经 `start/organize.ts` 的 `StartOrganizer` 读写 `Host.organizer`。

## AI 看画面

- `look/looks.ts` 的 `FrameLooks` 是 `aq_render_frames` 的像素来源：每次看用自己的看不见的导出合成器，放大是把渲染计划的相机定在那块上。
- 检查（`FrameLooks.run`）里每个场景单独跑，画面上还有别的片段时不判对比度；几个一起跑时停掉的，要单独重跑一次才算它的错。
- 一次检查的时间有限，跑不完是常事，场景的先后只由 `look/run-order.ts` 的 `RunOrder` 排：没轮到的下次先跑，先欠的更先，不照请求的先后，否则每次都查全部时后面的永远轮不到。检查从它开始过还没完的排到队尾（一起跑时被旁边带停、代码又没改的留着位子，等着单独跑），自己占满过一次的在最后轮流来，否则它们一直挡着别的。跑的时候导出、播放过，或者页面去过后台，都不算占满。对 AI 说的“下次从它开始”“它自己跑满过一次”也只从这里问：前一句只对队头的那一个是真的。改了跑 `look/run-order.test.ts`。
- 导出时总是等，播放时按设置等，页面在后台时等。
- 出来的图存进对话的图片库，随 `ToolEntry.images` 发给模型；只给人看的标 `forPeople`。

## 画面在预览里的位置

- 只由 `overlay/screen.ts` 的 `placePicture` 算，合成器照 `view` 消息摆画布，手柄、指针和安全区用同一个结果：各算各的就会对不上。框对齐屏幕的物理像素，和画多少像素无关；屏幕比例跟着 `quality.noteSize` 走，不要另外读 `devicePixelRatio`。
- 画多少像素只由 `preview/draw-size.ts` 的 `drawSize` 定：停住时等于屏幕上看得见的像素，不看画质；动的时候再按画质封顶。什么算在动、面板拖完多久换尺寸在 `preview/motion.ts`；拖数值只在画质降过、而且改的是画面时才算（`link.ts` 的 `#changesPicture`）。
- 浏览器测试里画布的大小跟着窗口走：读颜色用 `colorAt`，坐标照旧按 1920×1080 的成片写；要和导出逐像素比，先叫 `previewAtFullSize`。

## 显卡断开（`src/graphics`）

- 合成器递来的图一到就过 `inMemory`，不能直接画：断开后浏览器不知道别的页面递来的图没了，同一批里画在它后面的会全部消失，也不报错。要留着的图和小画布用 `memoryCanvas`；要存的、写进文件的包在 `pageGraphics.intact` 里做。
- 给人看的画布一律经 `useCanvas` 画：回来了它会再叫一次画的函数，浏览器不还就换 `key`、换一块新的。丢了内容到重新画好之间，画布带着 `data-blank`、由 `tokens.css` 藏起来，因为浏览器在里面画的是白底：组件不用管，也不要自己动这个标记。模块里留着的画布和画笔听 `pageGraphics.onLost` 换新，不等它恢复。
- 断开后浏览器可能有两分钟不给 WebGL，那不是“没有打开图形加速”：说画不了之前先看 `pageGraphics.isUnsure`。用 `previewShaders` 画的、问 `cannotDraw…` 的组件都调 `useShaderTimes`，WebGL 回来了会重画，不要自己定时再试。
- 合成器的 iframe（预览、试播、做小图的、导出和出图的）不再要了，用 `src/preview/send-away.ts` 的 `sendAway` 拿掉，显卡断开过的也一样：直接 `remove()`，里面的场景还在路上的画面会让同一个进程里别的合成器再断一次。卡死的、没打过招呼的（`send` 不给）当场拿掉。所以 iframe 要自己造，不交给 React：它外面的元素要跟着没了的，带 `move`，在 `useLayoutEffect` 的清理里叫（那时还在页面里）；键盘看守管到 `gone` 为止。导出的小窗一关，里面的页面当场就没了，所以关它走 `ExportWindow.close(left)`，等 `ExportCompositor.gone`。

## 场景写来的消息

- 场景的代码能给任何一页写消息，谁也拦不住。消息在有人读 `event.data` 时才在那一页里建起来，一条大的就让整个编辑器停住，所以陌生人写的只数、不读。和跑场景的合成器来往只走 `src/preview/line.ts` 的 `CompositorLine`：听、数、赶人都在里面，自己另写一个监听就漏了。
- 叫合成器拿掉场景的那句话走它给的端口（`sendAhead`），不排在刷屏的后面。预览和试播别的话走窗口（`send`）：合成器画之前靠窗口上的先后知道前面的都听完了（`heard`），计划和跳转搬到端口上，忙的时候就画过时的位置。导出那类不边听边画，全走端口。
- `guardPage`（`scene/src/page-messages.ts`）在 `mountEditor` 一开头装好：每条消息先交给经 `listenToPage` 听的，别处写来的到此为止，后面装的监听听不到（Monaco 会读每一条）。要数场景写来的消息，只用 `listenToPage`，不要自己在 `window` 上装：Chrome 按装的先后叫，写成捕获的也排在它后面，一条也数不到。Node 里的 `EventTarget` 也按先后，单元测试看不出浏览器之间的差别，改了跑 `e2e/scene-abuse.spec.ts`。
- 被拿掉过的场景（render 的 `isHung`：卡死、刷屏、抢键盘、乱发、反复重来）记在 `PreviewStatus`（`noteOutcome`），不是人要它跑的地方就不再跑：每拿掉一次，这个页面就少一个能跑场景的来源，一共 8 个。人再试时调 `retryHung`，等它跑起来没事才忘掉。新做一个跑场景的合成器，发现了要报回去，打开时要带上 `hung`。记的是 `scene-status` 的 `ran`，也就是跑的那一版，不是片段现在的代码：旧代码可能在改好的那版刚打开时才被拿掉。没有 `ran` 的没跑，只是照着 `hung` 说它停了，不算又坏了一次。导出那类只报捣乱的（`onHarm`），那里卡死可能只是机器忙；给 AI 看的画面另有 `FrameLooks` 的 `stopped`，卡死的也报。

## 安全模式

- 场景开始跑之前，窗口先在 `localStorage` 记下 `场景@修订`（`src/preview/opening-record.ts`）；停下来、合成器正常答话 10 秒，或页面正常离开才删。下次打开（`ProjectSession` 的 `beforeOpen`，项目的东西出现之前）有记录、它的窗口锁又没人拿着，这些场景就先不跑。代码改了修订就变，自己恢复。
- 清单在 `PreviewStatus` 的 `skip`，**每个跑场景的合成器都要带上**（导出那类走 `exportCompositorOptions`，试播走 `Workbench` 的 `sceneSetup`），否则看不见的合成器会再卡一次。让合成器多跑场景的改动，要先经 `PreviewLink` 的 `#noteStarting` 记下再发。

## 浏览器测试（`e2e`）

- 打开项目以后等 `projectOpen`（`e2e/support.ts`），不要只等选项卡出现：打开得慢时有一页盖着编辑器，按坐标点的（`page.mouse`）点在那一页上，什么也不发生。
- 只出现一会儿的东西（提示、抖动、片段亮起）从点之前就用 `watchFor`、`watchForLights` 看着：机器忙时，点完再看已经过去了。
- 拿截图比前后一不一样，不要截到右下角：那里的通知过一会儿自己收起。
