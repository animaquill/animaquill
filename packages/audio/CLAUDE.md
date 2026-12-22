# 混音（audio）

- 实时播放和导出跑同一个混音引擎（`src/engine/engine.ts`）。它按每个样本在时间轴上的时刻求值：不要另写一条路，也不要换成 Web Audio 的增益自动化，否则播放和导出会不一样。
- 声音的转场是音频计划里的增益（`SoundLayer.fades`，`core/src/sound-fades.ts` 的 `fadesGainAt`）。衔接转场让两边的声音在片段外多响一段（`SoundLayer.start`、`end`、`offset`），文件头尾以外是静音。
- 片段和轨道的音量、声像（`core/src/mix-plan.ts` 的 `gainAt`、`trackGainAt`、`monoPan`、`stereoPan`）同样逐样本求值。音量的关键帧在分贝上插值，−96 dB 及以下是静音；居中的声像直接取 1 和 0。格式说明在 `docs/project-format.md` 的“声音的音量和声像”。
- 守着这些的测试：`engine/engine.test.ts` 里转场的用例（和 `fadesGainAt` 逐样本比）、`engine/parity.test.ts`（怎么切块都逐样本相同）、`engine/volume-pan.test.ts`，和导出的浏览器测试 `video.spec.ts`（1.5 秒处 −10 dB）。
