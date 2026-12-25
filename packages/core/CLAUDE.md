# 文档模型和命令（core）

不碰 DOM。

## 命令

- 对项目的改动都走 `ProjectStore`：手动、AI、外部文件是同一条路。不要绕过它直接改 Yjs 文档。
- 新命令写在 `src/commands.ts`。命令只规划改动，校验都在写入之前完成：Yjs 不能回滚。
- 命令表就是操作登记表（`OPERATIONS`）。每个操作写明分组、级别（`edit`、`outside`、`human`）、返回（`result`）、可能的错误代码（`failures`）、AI 能不能用（`ai`）、AI 看不到的参数（`hiddenParams`；`why: "human"` 的只有人能用，别的来源写了就拒绝）。`declared.setup.ts` 核对每个命令只报声明过的代码、返回合乎 `result`。
- 参数名：`id` 只指这个对象自己的 ID，引用别的对象用它的种类名（`clip`、`track`）。同一个名字不能一会儿是 ID 一会儿是对象。
- 命令要经得起一次处理几千个片段：不要在循环里再扫一遍全部片段，先按轨道排序。
- 浮点时间只用来画和找位置。切不切、有没有空位用精确时间判断，否则片段边缘会判断错。
- 判断属性是不是动画用 `isAnimation`：数组也有 `keys`。
- 会挪动片段边缘的命令（移动、修剪、改时长、覆盖着放下）开头用 `joinsTogether` 记下首尾相接的衔接转场，最后用 `followJoins`：两边还相接就跟着走（包括换轨道），分开了就同一步删掉，结果里写 `joinsRemoved`。文件导入和多方同时改造成的分开不删，留给问题列表。
- 衔接转场在哪里生效、各占两边多少，都用 `src/joins.ts`，不要自己算。
- 会动的图片也是 `image`，时长在素材的 `info.duration`。片段有没有开头、能不能变速一律问 `isTimeless`、`isTimed`，不要按 `source.kind` 判断。它放完停在最后一帧，所以右端不设上限（`clockRange` 没有 `to`）；要知道内容到哪里为止（转场的余量）问 `contentRange`。
- 片段时钟永远和时间轴同速，素材时间只从 `src/clip-time.ts`（精确，给命令）和 `src/time-map.ts`（浮点，给画面、声音、场景，不带 core 的其余部分）来，不要自己写 `offset + …`。素材露到哪里是 `clockRange`，画面和声音的素材时刻是 `mediaTimeOf`。
- `loop` 的取余也只在这两个文件里，变速、视频、声音、动图、场景共用一套：`mediaMapOf(state, clip)` 给出带 `loop` 的 `TimeMap`，`mediaAt` 就是取余后的时刻，接缝在哪些时刻是 `loopSeams`，能不能循环问 `canLoop`。图层和画的人不再各自循环，否则预览、导出、胶片会对不上。
- `time.until` 是片段结尾在素材里的准确位置，凡是让结尾落到素材别处的命令（修剪、切开、滑移、改 offset）都要用 `withoutUntil` 去掉它，不然下次改速度会少几帧。
- 改速度时关键帧、效果范围、差异、试改都在 `src/speed-edits.ts` 里换算，连带的片段怎么走在 `src/time-warp.ts`。
- 定格（`src/freeze-edits.ts`）是一个速度 0 的普通片段：在那一刻切开，属性固定成 `sample` 出来的值。它的内容属性不能打关键帧（`frozen-content`），外面的动画可以。
- 段落、轨道、片段在一条时间轴里共用一套 ID，新建它们的命令按整条时间轴查重。
- 时间轴有多长只问 `src/model.ts` 的 `placedSections`、`timelineLength`，不读 `Section.duration`：最后一段可以没写时长，那就到最后一个片段的结尾为止（新项目就是这样），空时间轴的长度是 0。

## 错误

- 错误是代码加参数（`src/failures.ts` 的 `FAILURES`，`fail(code, params)`），core 不写句子。
- 加代码或 `invalid-value` 的规则时三处都加，测试会核对：中文在 `zh-CN.json` 的 `failures.*`（`ui/src/i18n/failures.ts`），给 AI 的英文在 `tools/src/failures-en.ts`，例子在 `src/failure-samples.ts`。

## 写入前的检查

- 一批命令写入前，它碰到的文档（`documentAt`）原本有效、写后无效就整批拒绝（`would-break-document`，`src/document-check.ts`）；原本就无效的不管。
- 时间轴只读变了的部分（`model.ts` 的 `mayBreak`）：没变的片段改前改后是同一个对象，只查变了的片段、变了的结构（`TimelineOutline`）和跨对象的规则，发现问题才完整查改前改后。五千个片段一次约 2.5 ms。改这里要跑 `fuzz-documents.test.ts`。

## 修订号

- 对外是带纪元的字符串（`store.revisionId`，`"<纪元>:<计数>"`），每个 `ProjectStore` 一个纪元，别的纪元一律 `stale-revision`。
- `baseRevision` 可以按路径给（函数），配合 `objectOfPath` 按对象记看过的修订号。

## 冲突的粒度

- 文档里哪些层是独立的 Map，由 `src/structure.ts` 定，它决定冲突的粒度。
- 不是每个对象都有的层用 `flat`：没有自己的 Map，值存在最近的 Map 里，键是从那里往下的路径。扁平层可以嵌套，比如整个版本差异都在时间轴的 `overrides` 里。空的也要在的层（语言）用 `standing`。
- 旧文档里已有的嵌套 Map 照常读，写入时迁到扁平键。把一层改成扁平的发布后，要提醒用户刷新还开着的旧页面：旧页面仍写旧的 Map，新键已有的值它写了也不生效。

## 撤销和并发

- 不用 `Y.UndoManager`：两边同时改一个字段再撤销时，它可能让这个字段没有值。撤销用命令记录的逆操作。用户自己的和文件夹那批的撤销，遇到同一属性的别的关键帧后来改过时，只退自己改的那几个（`Draft.takeBack` 的 `byKey`）；AI 的按 `undo-parts.ts` 的部分退。
- 涉及并发的改动要跑随机测试 `src/fuzz*.test.ts`，手写用例发现不了这类问题。分成几个文件是为了同时跑，共用的在 `fuzz-support.ts`。

## 文件进来

- 文件导入整份进来，或者整份不进来。只有 `origin === USER` 的文件能改项目的标签，`importFile` 必须明确传 `origin`。
- 读文件夹解析成项目在 `src/read-folder.ts`，与平台无关（Node 用 `@animaquill/core/disk-folder`）；界面层只做适配和翻译。

项目文件夹里在外面改了的文件用 `mergeFiles` 并入（`src/merge-files.ts`），以基准做三方合并：

- 基准是编辑器上次写出或读到的内容。从基准到新内容的差异才是外面的改动，只把它加到编辑器现在的内容上，编辑器还没写出去的改动不会被冲掉。
- 文档按 `structure.ts` 的层合并，单个素材、批注、场景和声音清单按字段合并，代码按行合并（`merge-text.ts`）。两边改了同一处保留编辑器的，列在 `conflicts`，带着外面那一侧（`theirs`）；`conflict.take` 换成另一侧，界面在 `ui/src/workbench/both-changed.ts`。
- 存成一个值、里面有好几项的（关键帧、主输出、轨道的效果、清单里的画幅和语言、场景的参数）按 `merge-parts.ts` 的形状表逐项合并。新加这样的字段要登记一行，没登记的整份取一边。这一种冲突是 `parts`：`theirs` 只在冲突处是外面的，`clashes` 列出是哪几处。
- 关键帧没有 ID，按时刻、内容和次序认是哪一个（`merge-keys.ts`）。值有重复、说不准是哪一个而另一边又动过它时，一定记一条冲突，不能悄悄落到别的关键帧上。改这里要跑 `fuzz-merge-keys.test.ts`。
- 一批文件是一次改动、一个来源（`folderBatch`，不算用户本人），用 `undoOrigin` 整批撤销，只留最近 `MAX_BATCHES` 批。
- 不管是谁做的、按时间一步步退用 `undoLatest`、`redoLatest`，来源由调用方给。用户做了新改动、那个任务继续写了或别的任务开始写以后，先前撤掉的 AI 改动不再由 `redoLatest` 做回来，只能指名重做（`redoOrigin`、`redoOriginPart`）。
- AI 做的单独退一处用 `partsOf`、`undoOriginPart`。一条命令写的默认同进退；各处互不相干的命令在登记时写 `separable`。只为给片段腾地方而加长时间轴用 `Draft.follow`，没有片段需要了它自己跟着退。单独一个字段退不回已经不在的片段、轨道、段落或时间轴上（`Draft.takeBack`、`wholesAbove`），留着算没撤，否则会存下空片段，项目导不出。改这里要跑 `fuzz-undo*.test.ts`。
- 批注指着片段时，时间在第一个片段的时钟上（`note-edits.ts`）。删片段、切片段、挪时钟只走 `removeClips`、`splitClip`、`moveClockForward`，批注在那里跟着走；一批的最后 `followNotes` 收拾指着没了的片段的。跟着走的写入用 `Draft.carry`（和给片段腾地方的 `Draft.follow` 是两回事）：不算冲突，不改“谁写的”，也不进撤销步骤，否则人动过时间轴以后 AI 的回话就撤不掉了。
- 撤销时批注的位置由 `note-moves.ts` 从现在的位置倒推（每次改动记着 `NoteMove`），不写回旧值，别人后来又挪过也留在同一处内容上。只退一部分时，剩下的那次改动记着的 `NoteMove` 也减掉退了的，不然再退其余时批注会多挪一次。改这里要跑 `fuzz-notes.test.ts`。
- 批注在文档里按字段存，两边同时改会剩下没有 `id` 的半条，`withWholeNotes` 不让它露出来。改批注的文字、状态和删批注只有用户能做。界面上看得到批注之前不给 AI：`note.*` 标着 `ai: { no: "later" }`，工具、手册里没有它，AI 调用时按没有这个命令回答。
- 不是用户本人时，文件里对标签的改动不并入，列在 `kept`。
- 外面删掉、项目还在用的东西留着。整份文件被删时，这个文件挡住等用户决定。
- 格式不对的文件挡住；它是时间轴时，连带挡住它的版本文件和登记它的清单，其余照常并入。
- 外面新用到编辑器刚删、还没写出去的东西，算对这条引用的冲突：保留编辑器的，丢掉外面这条引用。文件夹里还有没有它由 `baseOf`（批外文件的基准）说了算，所以必须传。
- 合并后会出错的文件挡住，挡不住时才整批不并入。合并本身出错时整批拒绝（`merge-failed`），不抛异常。
- 结果给出每个文件以后的基准，挡住的文件保留旧基准。

## 问题

- 模型在 `src/problems/`。一条问题是代码加参数（`ProjectProblem`），ID 由来源、代码、对象和参数算出，同一个问题总是同一个 ID。
- 只看项目数据就能算的（属性对不上、格式里有这一版做不到的）在 `staticProblems`；宿主报进来的按来源整组替换（`ProblemSet.report`），每个来源只管自己的那部分。
- 片段用到项目里没有的素材、场景、声音是 `staticProblems` 里的引用问题（`asset-missing` 等）。人的命令照收，只列问题：粘贴的片段可能来自别的项目。
- 格式里有、编辑器做不到的，只在确实有影响时报（`unsupported.ts`，每种都有“用了就报、没用不报”的测试）。编辑器做到一项就从表里删掉它，`docs/project-format.md` 的“校验和问题”跟着改。
- 会让成片不一样的带 `affectsOutput`，导出前会停下来问。
- 时间轴片尾、中间的空档（`src/problems/stretches.ts`）只在 AI 检查时进列表，不放进 `staticProblems`，免得人编辑途中被念。
- 画面上的毛病（`src/look.ts` 的 `pictureIssues`：字压字、被裁、贴边、太小、对比度、缺字体、被 canvas 盖住、整段在画面外）误报比漏报更糟：正在动、半透明、被挡住、转过的字一律不报。改阈值要过 `ui/e2e/look-issues.spec.ts` 的好画面样本，一条都不许报。
- 场景报的问题的代码都在 `src/problems/scene.ts`（`SCENE_LOADER_CODES`、`SCENE_API_CODES`），报的地方按这个类型写。加一个代码要同时给英文（`tools/src/scene-problems-en.ts`）和中文（`zh-CN.json` 的 `scene.problems.codes`），都写原因加改法：看的人和 AI 要能照着改对。
- 成片检查（黑屏、画面不动、没有声音、爆音、字出画）的判断在 `src/output-check.ts`（`outputIssues`，纯函数）。导出时顺带跑，也能单独跑，人和 AI 看同一份结果。

## 试改

- `src/trial.ts` 的 `Trial` 是核心，界面那层和规则见 `packages/ui/CLAUDE.md` 的“试改”。
- 命令做了文档看不出来的事（切割、时钟移动、移动片段）时用 `draft.note` 说明，`Trial` 从 `store.change` 读。
- `movedFrom` 只给用户用，只能指向同一批里移走的片段。

## 文字和字幕

- 标题和字幕是同一种来源 `text`，在视频轨上是标题，在字幕轨上是字幕，样子都是 `text.*` 属性。
- 字幕轨的样式和动画只在两处继承：画的时候（`src/text/inherit.ts` 的 `inherited`）和“没写时是什么”（`valueWithout` 的轨道参数）。`effectiveProperties` 和一切改片段的代码只看条目自己的，把轨道的值混进去会把它写死在条目上；字幕离开字幕轨（`clip.move`）时才写到条目上。
- 断行和每个字的位置只有 `src/text/layout.ts` 一份（纯函数，世界单位，字宽由调用方量）：画、手柄、打字、报给 AI 都用它，不在别处再算，否则看到的和点到的对不上。随时间变的字重、字距用 `keep` 保留原来的行和框。
- 文字的 `transform.x`、`y` 从 `text.place` 定的基点算（`view.ts` 的 `baseOf`），把画面上的位置写回属性前要减掉它。
- 新字幕轨的样子只由 `src/text/caption-place.ts` 的 `newCaptionLook` 定：已有字幕轨时抬到它们上面，两条同时出现也读得清。
- 样式（`src/text/styles.ts`）只是一组属性，用过就和它没有关系。`text.style` 用在单独一条字幕上时把整个样子都写在这一条（和轨道相同的也写），之后换整轨的样式不会带着它变；清掉 `text.*` 才重新跟着轨道。认一段文字现在是哪个样式用 `sameLook`，它把没写的按默认值比，不要直接比属性。
- 导入的字体由 `src/text/font-file.ts` 读名字和字重，有哪些字在导入时量好写进素材的 `font`：用的时候不再读文件。
- 名字怎么找到字体只看 `src/text/families.ts`（`fontFamilyOf`，先项目、后自带），从不用电脑上装的字体，否则换台电脑就变样。
- 场景模板带哪些字体（`scene-plan.ts`）只看默认值和片段里写的值，不看主题能选的全部：换主题也是会带来字体的改动。
- 会带来字体的改动（保存场景代码、放场景模板、给场景换主题、加文字、换字体、AI 的写工具）走 `src/text/with-fonts.ts` 的 `executeWithFonts`（放在哪要等字体到了再算的先 `fontsBefore`）：文件到了项目里，再把 `asset.add` 放在最前面一步写入，撤销一起走；取不到整批不写（`font-unavailable`，`reason` 分开说）。漏走这条路画面不会错，但项目文件夹里没有那款字体。按 T 放的文字不等字体，它随打的字一起写入（`fontsLackedBy`）。
- 波纹剪辑不被字幕挡住：字幕跟着时间走，变短或整条删掉，结果写 `captionsRemoved`。松手前的预览用同一套规则（`captionWithRoom`、`captionWithoutSpan`），不要在界面里另算。
- `words` 里没有字的一项是停下（`divide.ts` 的 `isPause`）：它说完前一个词，自己不占字。改字幕里的字或时间时它要留下、跟着走，数词、找词时跳过它。
- 切开、合并字幕时，一条里少掉的字在另一条里，这几步同一个 `bond`：撤销要退一起退（`undo-units.ts` 把它们并成一处），有一步退不动就整组留着（`Draft.leave`），否则丢字或重复。改这里要跑 `caption-undo.test.ts`。

## 声音

片段和轨道的音量、声像在 `src/mix-plan.ts`，声音的转场在 `src/sound-fades.ts`。怎么求值见 `packages/audio/CLAUDE.md`。
