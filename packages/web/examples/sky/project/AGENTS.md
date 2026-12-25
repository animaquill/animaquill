# Instructions for AI

This folder is an AnimaQuill project: a video made of timelines, clips, HTML scenes and code. The project format and the scene runtime are described in the AnimaQuill manual, which the aq_guide tool reads (topics "format/..." and "scene-runtime/...").

- Timelines, clips, keyframes, transitions and effects are changed with the aq_edit tool, not by writing their JSON files: aq_edit checks every change against the format and what others changed, and the user can undo it as one step.
- Code of scenes and sounds (files under scenes/, sounds/ and code/) and this file are text: aq_file_edit changes them, and so do your own file tools where you have them.
- After a change, aq_check_run lists what is wrong with the project.

## This project

横屏 42 秒，没有配音，靠画面和底部字幕讲。扁平插画，像绘本：天蓝、奶油黄、一点珊瑚红。

- 每一段是一个场景、一个片段，字和颜色都是片段的参数。山坡、小孩、狗、云、太阳的画法共用，在 `code/world.js`。
- 从头到尾是同一片山坡。第一段最后一秒镜头抬头看天，“蓝光来到眼睛”第一秒再低下来；光都从右边的太阳来。
- 近处的字写在场景里，解说写在字幕轨上，两处不说同一句话。
- 字体用自带的思源黑体。音乐和音效都是代码写的。

### 讲的事实

- 空气分子比光的波长小得多，散射的强弱和波长的四次方成反比（瑞利散射）。红光按 700 纳米、蓝光按 450 纳米算，(700 ÷ 450)⁴ ≈ 5.9，片子里说“约 6 倍”。
- 画面上红、蓝两道波的长短就是 700 比 450。光点、空气分子的大小和数量是示意，没有按比例。
- 太阳在地平线附近时，光穿过的空气是头顶直射时的三十多倍（Kasten 和 Young 1989 年的公式，地平线处约 38 倍）。
