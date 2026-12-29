# 混音（audio）

- 实时播放和导出跑同一个混音引擎（`src/engine/engine.ts`）。它按每个样本在时间轴上的时刻求值：不要另写一条路，也不要换成 Web Audio 的增益自动化，否则播放和导出会不一样。
- 声音的转场是音频计划里的增益（`SoundLayer.fades`，`core/src/sound-fades.ts` 的 `fadesGainAt`）。衔接转场让两边的声音在片段外多响一段（`SoundLayer.start`、`end`、`offset`），文件头尾以外是静音。
- 片段和轨道的音量、声像（`core/src/mix-plan.ts` 的 `gainAt`、`trackGainAt`、`monoPan`、`stereoPan`）同样逐样本求值。音量的关键帧在分贝上插值，−96 dB 及以下是静音；居中的声像直接取 1 和 0。格式说明在 `docs/project-format.md` 的“声音的音量和声像”。
- 守着这些的测试：`engine/engine.test.ts` 里转场的用例（和 `fadesGainAt` 逐样本比）、`engine/parity.test.ts`（怎么切块都逐样本相同）、`engine/volume-pan.test.ts`，和导出的浏览器测试 `video.spec.ts`（1.5 秒处 −10 dB）。
- 导出和 AI 听时，一个声音的文件从头到尾只打开一次（`SoundMixer`）：Opus、AAC 从中间开始解码和连续解码差最多 1 毫秒，段与段之间重开就是一声爆音。
- 预览每次播放引擎都从头来（`restart`），只有接着原处放时（播放中改了结构，或暂停后没改过，`goesOn`）效果器留着记住的东西，否则长混响每次都先静音一秒。
- 有效果时先算起播点之前的部分：没读到的样本不能先扔，还没打开的声音要等，没有文件的声音发 `end`、不等。守着它们的是 `engine/mixer-core.test.ts` 和 `packages/ui/e2e/mix-parity.spec.ts`。
- 预览的解码在 Worker 里（`time/reader-port.ts` 的 `Decoder`，另一头是 `engine/decode-port.ts`），页面画得再慢声音也连着：不要改回在页面上逐块解码，也不要一块一条消息，更不要等页面要一条才给一条（那样每画一张只到一条）。连着的块拼起来给，有缝隙的不能拼。算取走了多少要在交出去之前：样本转交给混音线程以后长度是 0。Worker 坏了由 `time/reader.ts` 的 `readOn` 从断的那个样本在页面上接着读。守着它们的是 `time/reader-port.test.ts` 和 `packages/ui/e2e/busy-sound.spec.ts`。
- 播放时一个文件只找一次，剪成几十段也一样（`PlaybackAudio` 的 `#find`）：找一次要页面转好几轮，画得慢的页面一秒只有两三轮，每段都找，声音就要等好几秒才响。
- 变速保持音调和移调在 `src/time/`（WSOLA，`StretchReader` 是读样本的一层，混音引擎不知道有变速）：要算的只有每 10 毫秒从素材哪里取（`StretchTable`），**钉在素材上、按 20 秒一块**，片段的起止、`zero`、方向都不进表的键，所以切割、滑移、倒放都用同一张表，从哪里开始读都逐样本相同（`stretch-reader.test.ts`）。没有声音的一段（素材之外、快得听不清）不给块，不能给单声道的静音块：引擎按最后一块定声道数。改了 `wsola.ts` 里会让取样位置变的任何东西，都要升 `WSOLA_VERSION`，不然会用到按旧算法存下的表。
- 变速的声音在解码那一侧做成片段时钟上的 48 kHz，混音引擎不知道速度：它拿到的每个声音都和时间轴同速。走哪一种由 `src/time/resample.ts` 的 `readerOf` 定，先循环再变速：保持音调和移调走 `StretchReader`，不保持音调的和原速倒放走 `retimed`（像磁带）。预览（`time/preview.ts` 的 `PreviewStretches`，在 Worker 里算，没算好先从播放头用临时的位置放，算好了在两边最合的地方换过去）和导出（`SoundMixer`）都走它，算好以后逐样本相同。
