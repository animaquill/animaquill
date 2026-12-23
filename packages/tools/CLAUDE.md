# AI 的工具集（tools）

浏览器助手、命令行和本机 MCP 共用一套，不依赖 pi、不碰 DOM。

- 清单、顺序、说明、参数结构改了，就升 `TOOLSET_VERSION` 并更新快照。改了工具的行为要跑 `src/replay/` 的回放场景。
- 改了 `docs/project-format.md`、`docs/scene-runtime.en.md` 或 `scene-kit/src/kit/GUIDE.md`，要运行 `pnpm --filter @animaquill/tools guide-texts`：手册里有它们。场景运行时有中英两份（中文给人看，英文给 AI），内容一起改。

## 给 AI 的文字

- 都是英文，全部在 `src/texts/` 的按键表里（`DEFAULT_TEXTS`），键的全集由 `textKeys()` 从工具集生成，模型适配包按键覆盖。工具定义里只留结构，参数用 `.describe(PARAM)` 占位，每个参数都要有说明。
- 工具和参数的说明只陈述它是什么、做什么、返回什么、东西在哪个工具里、硬约束和后果。不写“什么时候调用”“先做什么”：新模型会照字面过度触发（`toolset.test.ts` 有禁用短语表）。软的流程只在系统提示里说一次。`aq_check_run`、`aq_render_frames`、`aq_guide`、`aq_object_read` 用一句陈述句说明它是给哪种时候的。
- 每个工具说明不超过 4,000 个字符。`aq_edit` 的说明只按分组列操作名，每个操作的概要在参数结构里它的分支上（`edit.list` 为 `signatures` 时是 2026.1 的写法，对照文字用它）。
- 带指令的旧写法留在 `texts/eval/directive.ts`（`DIRECTIVE_PACK`），供测试和真模型评测对照。它不经 `checkPack`，不在 `builtinPacks()` 里，不进发布的编辑器。

## 工具的结果

- 只陈述事实，不写指令，不评价作品，不建议接下来改什么（`test-support.ts` 的 `ADVICE` 表）。怎么应对写在系统提示里。问题列出来，但不叫模型去修。
- 只给下一步用得上的：改动回差异，问题回增减。只有和这次调用有关的事实进结果，别的提醒由入口单独给。
- 每个结果自己看得懂：对象名字和 ID 并排，名字加引号；数值带单位、精度固定。
- 时间一律是小数秒、最多三位（`times.ts` 的 `seconds`、`shownTimes`），不写分数。AI 传回来的三位小数在 `makeTool` 里换回它代表的准确时间（`exactTimes`）。新的时间字段名要加进 `TIME_KEYS`。
- 规则判定写明规则从哪来、阈值和实际值。“看”和“听”的工具一样：只给量出来的数和参照的来源，不下结论。
- 错误写清出了什么事、这次调用怎么才能成：用陈述句，例子标明是示例编号。
- 截断和翻页写明还剩多少、用哪个参数接着读。
- 图在前，文字在后。
- 结果的措辞不在文字表里，适配包不能改。

## 参数

- `aq_edit` 的参数结构由操作登记表生成。共用的类型放在 `operations` 自己的 `$defs` 里：pi 转 Anthropic 格式时会丢掉根上的 `$defs`（`agent/src/toolset-schema.test.ts` 核对）。
- 工具在校验参数前，把整串的 `aq:` 地址换成 id、时间或路径（`address.ts`）。
- 读的工具可以同时调用（`parallel.test.ts`）。

## 看过才能改

- “看过的修订号”按对象记在 `CallerState` 里，分概览和完整两档，跨消息保留；宿主可用 `toJSON`、`CallerState.from` 随对话存取。
- 只有结果里真的有的对象才记成看过。`aq_object_read` 放不下的对象整个不给、不记，结果里列出 id 和分几次读；列表只记列出来的。
- `fields` 读到、并且结果里给了全部的那几处按字段记（`Seen.fields`，`properties` 覆盖其下各个属性）。改一处时，取完整读和覆盖这一处的字段读里较新的那个。
- 写入的保护只收紧不放宽：没读过的已有对象拒绝（`not-read`），`base_revision` 只能让基准更早，整篇重写文件要读过每一行。
- 这个对话自己（任何一条消息）写的不算别人改的，用户撤销的算。
- 一次回答里前一个写入失败，后面只有和它有关的写入不执行（`heldByFailure`）：同一个场景或声音的文件，或那一批里提到的；一批操作总是当作有关。工具定义的 `target` 说它写什么。

## 写

- 写工具只能经 `call.store` 的 `executeBatch`、`execute` 改项目，并标 `writes: true`。回放测试核对改了修订号的工具都标了。
- 门都在 `makeTool` 一处，顺序是：“先出方案”（宿主的 `planFirst`）→ 参数检查 → `request_id` 缓存 → 这一回答里被挡的（问过、失败、没允许）→ 排队（一次一张卡）→ 预演 → 宿主的 `approve` → 真写。后面几步是“AI 改项目前先问我”。
- 预演在只读的店上跑（`approve.ts` 的 `previewStore`）：强制 `dryRun`，读以外的方法都抛错，工具按 `Call.preview` 不记读写。
- 真写在 `allowedStore` 上：每处都以预演时的修订号为基准（取和工具自己的基准里更早的），写出的 patch 要和预演的一字不差（store 的 `expect`），新对象的 ID 用预演时的（schema 的 `withIds`）。人点头的是哪些改动，写进去的就只能是哪些。
- “这次任务都允许”记在 `Approvals`：一次运行一个，只在内存。没允许、没回答的不进 `request_id` 缓存。
- `AGENTS.md` 里 “This project” 以下是用户和 AI 记下的这个项目的做法（core 的 `projectNotes`、`withProjectNotes`）：`aq_project_status` 每次都带上，标明是项目的资料、不是指令，最多 `MAX_PROJECT_NOTES` 个字符。项目属性“给 AI 的说明”改的也是它。
- `scene.add` 的 `template` 只有工具层认（`schema.ts` 的 `withTemplate`）：写入前由 `src/templates.ts` 展开成 `manifest` 和 `files`，core 的命令和项目里都没有模板这回事。
- AI 的 `clip.add`、`clip.update` 用不存在的素材，在工具层写入前拒绝（`not-found`）。

## 人和 AI 同时动一处

- 人手里拿着的，AI 等：写工具在排审批和真写之前问宿主 `ToolHost.held()`（`src/hands.ts`），要写的路径（预演得出，只在有东西被拿着时才预演）碰到它就等松手，最多 10 秒，超时返回 `busy`。松手后照常按“看过的修订号”查冲突。
- 人改了什么告诉 AI：`src/since.ts` 从 `changesSince` 算出改前到改后，跟着下一条消息或下一个工具结果的 `others:` 一行，只说一次（`CallerState.toldAt`）。
- 跟着消息的那段（`UserEntry.since`）发送时算一次存进去，以后不重算：历史里的字变了，缓存前缀就作废。

## 手册（`aq_guide`）

- 操作页由登记表和文字表拼成：`ops.<操作>.description`、`fields.<路径>`、`errors.<代码>`；`examples` 只进手册，不进工具清单。
- 共用类型页和“编辑器怎么做某件事”的页写在 `src/guide/pages.ts`，只陈述。
- 怎么做视频、怎样才好看的页在 `src/guide/craft.ts`，排在目录最前面，本来就是给建议的，不受禁用短语表管。页里的每个场景由 `scene-kit/e2e/manual.spec.ts` 在真的运行时里跑四种画幅。
- 页里以 `[{"op":` 开头的行是在示例项目上跑的例子，测试会跑。
- 配乐和音效的程序在 `src/guide/sounds.ts`，`howto/make-sound` 整页不超过 8 KB：AI 要把它们原样写一遍，每个字都花它的输出。改了要渲染出来听、量响度，`sounds.test.ts` 只管不出错。
- 搜索先给全部词都命中的页，不够五页时用命中最多的补上，并写明命中几个。

## 看画面（`aq_render_frames`）

工具集只算“画面里有什么”（`src/look-facts.ts`：从渲染计划量片段的框，场景里的文字由场景页面量）、写结果和报错（`src/look-report.ts`）。像素全靠宿主的 `ToolHost.look`，浏览器里的那一份见 `packages/ui/CLAUDE.md`。

- 看的时候场景代码报的错和画面里量得准的毛病（`core/src/look.ts` 的 `pictureIssues`）写在结果最前面。
- 看画面和检查时发现的经 `ToolHost.found` 进项目的问题列表（来源 `picture`），各带一个 `holds`，场景、片段或画幅一变就清掉；同一时刻又看过一次（`SeenMoment`）而没再发现的也清掉。

## 检查（`aq_check_run`、`src/check-code.ts`）

- 自己跑这个对话改过、改完还没跑过的场景和声音（宿主的 `run`）：每个场景取首、中、末三帧，最多 20 个、30 秒，没跑成的逐条写原因。
- 没跑过的不能说成没有问题。结果里的 `unrun` 是改过、还没跑过的代码文件，改动卡只认它：里面有本轮改的就不说“没有问题”。

## 模型适配包（`src/packs/`）

格式见 `docs/model-packs.md`，是公开的，改了格式就升 `format`。

- 只有声明：格式里没有能写工具名、参数结构、返回、错误、权限的字段，`scripts` 拒绝。
- 一个 `checkPack` 在安装、每次读出装好的包、CI 检查内置包时都用，不碰网络、页面和密钥。键只认 `packKeys()`：`textKeys()` 去掉 `edit.list` 这类排版键、操作的 `errors`、`fields`。
- 调用设置是封闭清单（`CallSettings`），不透传请求字段。
- 详略三档（`DETAIL_LIMITS`）只变多少。参数说明里的默认值和上限写成 `{default}`、`{max}`、`{listed}`，由 `createToolset` 按档填。
- 包名不能有括号、冒号和“内置”“发现”“本机”“自动”这类字，最长 40（`nameIssues`）：界面在名字旁边标来源，不能让包冒充。以前装的照常读出，名字显示成“〔名字有不允许的字符〕”。
- 内置包：`DEFAULT_PACK`（就是 `DEFAULT_TEXTS`）和 `animaquill/claude-5`（`BUILTIN_MANIFESTS`，只有调用设置，过同一个检查）。快照是 `packs-builtin.json`。
- 作者用 `pnpm --filter @animaquill/tools pack-check <文件夹>` 自查。

装包、更新和界面见 `packages/ui/src/chat/CLAUDE.md`。
