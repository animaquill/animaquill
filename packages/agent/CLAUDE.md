# 浏览器里的 AI 助手（agent）

## pi

- pi（`@earendil-works/*`，锁定准确版本）只在 `src/pi.ts` 里使用，升级 pi 只改这个文件。它只能用 `import()` 加载，别处只引用它的类型：它很大，静态引用就进了首屏。
- 对话按我们自己的格式（`entries.ts`）存，不存 pi 的消息。
- 回放历史时 OpenAI Responses 的调用只带 call id（`callIdOf`）：我们不存 reasoning 项，留着 `fc_` 项 id 会被拒。
- 推理“关”照样交给 pi，由它取模型支持的最低档。pi 不认识的模型借它认识的最近的版本（`relativeOf`）。
- 谁都不知道上限的模型不发输出上限（`unlimited`），协议一定要的（Anthropic）给 32000。
- 回答写到上限被截断时任务自己接着做（`GO_ON`、`CUT_OFF`，只想了没说话的是 `THOUGHT_OUT`），连着 `MOST_CUT_OFF` 次才停。给人看和发给别的对话时，接着写的几条合成一条回答（`wordsOfAnswers`）。
- 历史里不在当前清单里的工具调用转成文字发出。

## 改项目

- AI 用 `@animaquill/tools` 的工具集改项目（`assistant.ts` 转接），工具集自己的校验先于 pi 的。
- 来源是每条消息一个 `aiTask`，按 `undoOrigin` 整批撤销。
- `CallerState` 随对话存取，每次模型回答开始时 `beginAnswer()`（宿主也可以给 `ToolHost.answer`；都不给时，失败的写入只在 `HOLD_MS` 内挡后面的改动）。
- 结果里给人看的数据存进 `ToolEntry.data`，不发给模型。`data.others` 是“这期间别人改了什么”（`othersOf`，和给模型的那一行同源），`aq_edit` 的 `data.problems` 是这批改动让问题增减了多少。
- `aq_check_run` 自己跑改过、还没跑过的代码（宿主的 `run`），`checkedNow`、`ranNow` 说出现在这一版跑过没有。

## 提示和适配包

- 系统提示由 `systemPromptOf` 按八段拼。
- 系统提示、工具文字、调用设置和结果的详略来自这一轮的模型适配包。对话钉住第一轮选的包，模型变了下一轮重选；每条回答记下 `texts` 和 `pack`。

## 密钥

- 每个服务的 key、地址和请求头是一份秘密（`ServiceSecret`），只放 `Host.keys`，不进设置、项目和报告。存下的设置里没有它们（`writeAiSettings`、`secretsOf`），读的时候放回去（`withSecrets`）。
- 服务说的话都要过 `withoutKeys`。名字整个是密钥的字段不留（`isSecretName`）。

## AI 设置（`ai-settings.ts`）

所有窗口共用，窗口的版本可能不同，所以读得又严又宽：

- 每个服务启用多个模型，一个默认模型 `default`，另有 `reasoningFor`、`packFor`。默认模型总是启用着的，最后一个启用的模型关不掉。
- 旧版本的读到时升级，各版本差在哪写在文件开头。
- 读不懂的服务和字段原样留着写回去。更新版本写的（`version` 不认识）和不是设置的都不覆盖，界面提示先更新或重新开始（`AiSettingsStore.held`）。
- 写的时候照旧带 `current` 和每个服务的 `model` 给最早的页面，同时另存一份到 `ai.latest`。那种页面写回第 1 版时，以 `ai.latest` 为底，只并入它真改了的（`recoverOldWrite`），不降级；处理前先重读 `ai`，已经是新版就直接用。

## 对话的运行

- 每条回答记下用量（`AssistantEntry.usage`，`usageOf`）、`endedAt` 和思考用时，转换历史时用量带回给 pi。token 总是有；花费只在 pi 目录里列着这个模型本身、或者服务报了账单时才有；上下文大小只在 pi 认识这个模型时才有。不要猜一个数显示出来。
- 任务停了以后不再发下一次请求（`finishTurn`）：pi 自己不管，会再发一次并把中止当成出错。
- 限流、服务器错误和断线由 `Conversation` 自己重试 5 次（2、4、8、16、30 秒，共一分钟，或按服务说的 retry-after，`retry.ts`）。额度用完、key 错不重试。重试中的失败不记进对话。
- 失败的任务可以 `retry()`：同一个任务、从停下的地方接着（`runTask` 不带 `prompt` 时走 pi 的 `continue`，所以 `messagesOf` 不发失败和停下的空回答）。
- 正在写的字和思考在 `Conversation.live`（`live.ts`，React 外的小仓库）。对话的快照只在回答或工具开始、结束、等重试时变，否则每个字都重画整个聊天栏。

## AI 服务的目录（`services.ts`、`requests.ts`）

- 推荐型号的第一个是默认，能看图的放第一。注释里写核对日期，升级 pi 时照新目录重核。
- `blocksBrowsers` 只标预检就不过的；`hidesRefusal` 是拒绝 key 的回答不带跨域头的，这时页面只看到网络错误。
- 库自己加的请求头在 `withoutChatter` 里去掉：有几家只因为它们过不了预检。
- 列模型和聊天都用同一个 `fetch`（`Endpoint.fetch`）。请求走哪条路由界面定，见 `packages/ui/src/chat/CLAUDE.md`。

## 图片

- 没人说能不能看图的模型带着图试。请求真的带了图、服务又明说这个模型不收图（`refusesPictures`，单张图坏了、格式不对、太大不算）就去掉图重发，重发成功才记到这个模型的设置里（`Pictures.blind`）。
- 图片在发送时才读成 base64。没带上图片字节的（看不了图、图不在这台设备上、比最近 `MOST_PICTURES_SENT` 张更早）只发说明行，并在行末写 `not attached: <原因>`（`NOT_ATTACHED`）。
- 系统提示 `host` 段后由宿主按模型能不能看图接一句（`PICTURE_FACTS`）。它不在文字表里，适配包不能改。
