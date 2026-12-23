/**
 * What people and other tools call what a page is about, in Chinese and English: a search finds the
 * page by them, and nothing shows them. Only words the page does answer: with everything in here a
 * search would find everything. Between commas is one name, as somebody would type it.
 */
const WORDS: Readonly<Record<string, string>> = {
  "howto/start":
    "开始, 从零开始, 做视频, 做一个视频, 新手, 步骤, 流程, make a video, create a video, getting started, workflow",
  "howto/look":
    "好看, 排版, 版式, 设计, 配色, 颜色搭配, 层次, design, layout, typography, color palette, composition, hierarchy",
  "howto/motion":
    "动效, 动画, 动画节奏, 缓动, 弹簧, 节奏, animation, animate, easing, ease, motion design, spring, stagger",
  "howto/scene-kit":
    "图表, 柱状图, 折线图, 饼图, 数字滚动, 手绘, 主题, 场景工具包, 数据可视化, chart, bar chart, line chart, pie chart, graph, counter, count up, theme, svg, camera, data-at, k-stage",
  "howto/templates": "模板, 现成的场景, 套用, 片头, 片尾, template, preset scene, intro, outro",
  "howto/cut-video":
    "剪辑, 粗剪, 剪掉, 去掉停顿, 去气口, 静音片段, 口播, 剪口播, 混剪, rough cut, jump cut, remove silence, cut footage, talking head, trim silence",
  "howto/portrait":
    "竖屏, 横屏, 横转竖, 画幅, 比例, 安全区, 抖音, 小红书, 视频号, 快手, vertical, portrait, landscape, 9:16, 16:9, 1:1, aspect ratio, safe area, tiktok, reels, shorts",
  "howto/batches":
    "撤销, 重做, 试跑, 批量, 冲突, undo, redo, dry run, dry_run, batch, conflict, request_id",
  "howto/times": "时间, 时间码, 帧, 帧率换算, 时间怎么写, timecode, frames, seconds, time format",
  "howto/speed":
    "慢动作, 慢放, 快放, 加速, 减速, 变速, 倍速, 倒放, 倒着放, 定格, 冻结, slow motion, slowmo, slow-mo, speed up, speed ramp, fast forward, time lapse, reverse, freeze frame, playback rate, playbackrate, timeremap",
  "howto/loop": "循环, 重复播放, 循环播放, loop, repeat",
  "howto/keyframes":
    "关键帧, 动画, 让它动起来, 移动, 缩放动画, 推近, 运镜, 自动关键帧, 位置, 大小, 缩放, 旋转, keyframe, animate, animation, ken burns, zoom in, pan and zoom, move across, position, scale, rotate, rotation",
  "types/PropertyEdit":
    "透明度, 不透明度, 混合模式, 叠加, 位置, 大小, 缩放, 旋转, 锚点, 铺满, 适应, opacity, alpha, transparency, blend mode, position, scale, rotation, anchor point, transform, object-fit, fit, cover",
  "types/PropertyValue":
    "缓动, 贝塞尔, 弹簧, 弹性, 抖动, 晃动, easing, ease in, ease out, cubic-bezier, bezier, spring, bounce, elastic, wiggle, shake, noise",
  "types/PropertyOwner": "master volume, 主输出, 总音量",
  "types/ClipSource":
    "纯色, 色块, 纯色背景, solid, color clip, image clip, 图片, 照片, picture, photo",
  "types/Transition": "转场列表, 转场参数, transition types, transition values, 百叶窗, 漏光, 故障",
  "types/TextProperties":
    "字体, 字号, 字重, 加粗, 斜体, 行距, 字距, 描边, 文字颜色, 文字阴影, 对齐, 文字背景, 高亮, 逐词高亮, 卡拉ok, font, font size, fontsize, font family, fontfamily, bold, italic, line height, letter spacing, stroke, text outline, text color, text shadow, align, karaoke, highlight words",
  "types/SceneManifest": "场景参数, 可调参数, scene.json, sound.json, manifest, params, parameters",
  "howto/transitions":
    "转场, 淡入, 淡出, 淡入淡出, 渐入, 渐出, 交叉淡化, 叠化, 溶解, 入场, 出场, 入场动画, 出场动画, 黑场, 擦除, 推入, 滑入, fade, fade in, fade out, fade to black, crossfade, cross fade, cross dissolve, dissolve, transition, wipe, slide in, enter, exit",
  "howto/choose-transition": "选什么转场, 用哪个转场, 转场, which transition, hard cut, 硬切",
  "howto/text":
    "标题, 文字, 加字, 花字, 人名条, 水印, 贴纸文字, title, text overlay, lower third, name tag, watermark, heading, typewriter, 打字机",
  "howto/captions":
    "字幕, 字幕位置, 双语字幕, 字幕样式, 歌词, srt, vtt, webvtt, 逐字稿, 台词, caption, captions, subtitle, subtitles, caption position, subtitle position, bilingual, lyrics",
  "howto/effects":
    "特效, 效果, 滤镜, 调色, 模糊, 马赛克, 打码, 圆角, 阴影, 绿幕, 抠图, 抠像, 裁剪, 画中画, 亮度, 对比度, 饱和度, 发光, 暗角, 色温, 镜像, 翻转, 蒙版, effect, filter, blur, mosaic, censor, rounded corners, border radius, drop shadow, green screen, chroma key, color grading, color correction, lut, crop, mask, vignette, glow, brightness, contrast, saturation, sharpen, flip, mirror, picture in picture, pip",
  "howto/assets":
    "素材, 导入素材, 上传, 图片, 照片, 换素材, 替换素材, 标签, asset, upload, import media, import a video, stock footage, image, replace footage",
  "howto/scene-code":
    "写代码, 场景代码, 网页动画, html, css, javascript, three.js, threejs, webgl, 3d, 三维, gsap, lottie, canvas, scene code",
  "howto/scene-performance":
    "卡顿, 卡, 掉帧, 慢, 性能, 不流畅, lag, laggy, slow preview, dropped frames, performance, stutter, optimize",
  "howto/frames":
    "截图, 看画面, 看效果, 渲染一帧, 检查画面, 预览图, screenshot, preview image, see the picture, render frame, render frames, check the picture, still image, thumbnail",
  "howto/mixing":
    "混音, 均衡, 均衡器, 压缩, 压缩器, 限幅, 混响, 声像, 闪避, 总线, mixing, mixer, equalizer, eq, compressor, limiter, reverb, pan, echo, mastering, audio effects, ducking",
  "howto/make-sound":
    "背景音乐, 配乐, 音乐, 音效, 声音效果, 转场音效, bgm, music, background music, soundtrack, sound effect, sound effects, sfx, whoosh",
  "howto/sound":
    "响度, 音量, 声音太小, 声音太大, 破音, 爆音, 调音量, loudness, lufs, volume, clipping, too loud, too quiet, audio levels, analyze audio, 节拍, 卡点, beat",
  "howto/export":
    "导出, 导出视频, 渲染视频, 转成 mp4, 转 mp4, 转成 gif, 码率, 编码, 分辨率, 压缩体积, 成片, export, render video, render to mp4, convert to mp4, mp4, webm, gif, mov, h264, h.264, hevc, bitrate, codec, resolution, 4k, 1080p, file size, download",
  "ops/project.setFrameRate": "帧率, fps, frame rate, framerate, 60fps, 30fps, 24fps",
  "ops/project.setFormats":
    "画幅, 改画幅, 画布大小, 改尺寸, canvas size, resize canvas, picture size",
  "ops/project.setCover": "封面, 封面图, cover, poster, thumbnail",
  "ops/project.setCredits": "署名, 片尾名单, credits, attribution",
  "ops/project.setLanguages": "多语言, 语言, language, languages, translate, 翻译",
  "ops/timeline.setBackground": "背景色, 背景颜色, 背景, background color, background",
  "ops/section.add": "章节, 段落, 分段, 总时长, chapter, chapters, longer timeline, section",
  "ops/section.update": "总时长, 改时长, timeline length, video length, total duration",
  "ops/track.add": "轨道, 加轨道, 新建轨道, add track, new track, layer",
  "ops/track.update": "静音, 轨道静音, 独奏, 锁定, 隐藏轨道, mute, muted, solo, lock, hide track",
  "ops/track.move":
    "层级, 图层顺序, 置顶, 在最前面, 在后面, z-index, zindex, layer order, bring to front, send to back",
  "ops/clip.add":
    "加片段, 放到时间轴, 复制片段, 画中画, add clip, insert clip, duplicate, copy clip, picture in picture, pip",
  "ops/clip.remove": "删除片段, 删除, 波纹删除, delete clip, delete, ripple delete, remove clip",
  "ops/timeline.removeRange":
    "删掉一段, 剪掉一段, 提取, 抬起, cut out a part, delete range, extract, lift",
  "ops/timeline.closeGap": "去空隙, 空隙, 空白, gap, gaps, close gaps",
  "ops/clip.move": "移动片段, 挪位置, move clip, reorder, 换顺序",
  "ops/clip.trim": "裁短, 修剪, 掐头去尾, 剪短, trim, shorten, shorter, in point, out point",
  "ops/clip.split": "切开, 分割, 剪开, 剃刀, split, razor, cut in two, blade",
  "ops/clip.setSpeed":
    "慢动作, 变速, 倍速, 倒放, 加速, slow motion, speed, speed up, reverse, playbackrate",
  "ops/clip.freeze": "定格, 冻结, 静帧, freeze, freeze frame, hold frame",
  "ops/clip.slip": "滑移, slip",
  "ops/clip.slide": "滑动, slide edit",
  "ops/clip.roll": "滚动编辑, rolling edit, roll",
  "ops/clip.link": "链接, 编组, 成组, 音画同步, link, group",
  "ops/clip.unlink": "分离音频, 音画分离, 取消链接, 取消编组, detach audio, unlink, ungroup",
  "ops/clip.update": "隐藏片段, 换源, hide clip, visibility",
  "ops/clip.setTransition":
    "淡入, 淡出, 入场, 出场, 入场动画, 出场动画, fade in, fade out, enter, exit, clip animation",
  "ops/join.add":
    "转场, 交叉淡化, 叠化, add transition, crossfade, cross dissolve, dissolve, transition between clips",
  "ops/effect.add": "加特效, 加滤镜, 滤镜, add effect, add filter",
  "ops/property.edit":
    "透明度, 音量, 改音量, 设置属性, 关键帧, opacity, volume, set property, add keyframe",
  "ops/text.add": "加标题, 加文字, 标题, add title, add text",
  "ops/text.style":
    "caption.style, 字幕样式, 文字样式, 改字体, 换字体, 花字, text style, subtitle style, caption style, style presets",
  "ops/caption.add": "加字幕, 字幕, 双语字幕, add captions, add subtitles",
  "ops/caption.import": "导入字幕, srt, vtt, import subtitles, import srt",
  "ops/caption.fromScript":
    "文案, 稿子, 台词, 按稿子加字幕, script, transcript, script to captions",
  "ops/caption.shift": "字幕不同步, 字幕对不上, 字幕延迟, captions out of sync, subtitle delay",
  "ops/marker.add": "标记, 打点, 卡点, marker, cue point",
  "ops/source.replace": "替换素材, 换素材, replace footage, swap media, relink",
  "ops/scene.add": "新建场景, 写场景, create scene, new scene",
  "scene-runtime/built-in-libraries":
    "three.js, threejs, 3d, 三维, gsap, d3, lottie, library, npm, cdn",
  "scene-runtime/what-is-not-the-same-every-time":
    "随机, 随机数, random, math.random, date.now, deterministic",
  "scene-runtime/time": "requestanimationframe, settimeout, css animation, clock",
  "scene-runtime/limits": "联网, 网络请求, 外链, fetch, network, external url, cdn",
  "scene-runtime/sound": "合成声音, 声音代码, web audio, webaudio, synth, synthesis, oscillator",
};

/** What the editor does not do, by what people ask for, and what does it instead. */
const NOT_THERE: readonly { words: string; line: string }[] = [
  {
    words:
      "语音识别, 语音转文字, 语音转字幕, 自动字幕, 识别字幕, 转写, 听写, 自动识别, transcribe, transcription, transcript, speech, speech to text, speech-to-text, speech recognition, stt, asr, whisper, auto captions, auto caption, auto subtitles, automatic subtitles, listen to what is said",
    line: 'not there: speech recognition. Nothing here hears words. What is said comes from the user, as a script (caption.fromScript spreads it over the time, caption.add takes times) or as an SRT or WebVTT file, which most speech tools write (caption.import): topic "howto/captions". The rest of the work does not wait for it: pauses (aq_audio_analyze) and the picture show where to cut, and words to be replaced hold the place.',
  },
  {
    words:
      "配音, 语音合成, 文字转语音, 朗读, 旁白, 念稿, ai 配音, tts, text to speech, text-to-speech, speech, speech synthesis, voice over, voiceover, voice-over, narration, dubbing, ai voice, read aloud, elevenlabs",
    line: 'not there: a voice that reads text. The user records it in the editor or brings a file of it, which goes on an audio track; until then the script is there as captions (caption.fromScript): topic "howto/captions".',
  },
  {
    words: "翻译字幕, 自动翻译, translate, translation, translate subtitles, auto translate",
    line: 'not there: a translation service. A translation written by hand goes into a caption as its second language (second in caption.add and caption.update): topic "howto/captions".',
  },
  {
    words:
      "生成图片, 生成视频, 文生图, 文生视频, ai 生图, 生图, generate image, image generation, text to image, text to video, generate video, stock footage, 素材库",
    line: 'not there: pictures or footage made or fetched by AI. A scene draws in code (topic "howto/scene-kit"), and the user brings files in (topic "howto/assets").',
  },
];

/** The pages about what is not there, which come up with it. */
const INSTEAD: readonly string[] = NOT_THERE.map(
  ({ line }) => /topic "([^"]+)"/.exec(line)?.[1] as string,
);

const listOf = (words: string) => words.split(/,\s+/);
const CHINESE = /[㐀-鿿]/;

/** How well a query says a name: its length where it has it, 0 where not. */
function saysName(query: string, name: string): number {
  if (CHINESE.test(name)) {
    // Chinese has no spaces, so a name is in there as it is; and half of one is the start of it.
    const bare = query.replaceAll(/\s+/g, "");
    const own = name.replaceAll(/\s+/g, "");
    if (bare.includes(own)) return own.length * 3;
    return bare.length >= 2 && own.includes(bare) ? bare.length : 0;
  }
  // Whole words: eq is not in sequence.
  const escaped = name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  return new RegExp(`(?<![a-z0-9])${escaped}(?:s|es)?(?![a-z0-9])`).test(query) ? name.length : 0;
}

const best = (query: string, words: string) =>
  Math.max(0, ...listOf(words).map((name) => saysName(query, name)));

/** How much a query calls the page of a topic by a name of what it is about: 0 where not at all. */
export function namedIn(query: string, topic: string): number {
  const words = Object.hasOwn(WORDS, topic) ? (WORDS[topic] as string) : "";
  const instead = NOT_THERE.filter((_, index) => INSTEAD[index] === topic);
  return Math.max(best(query, words), ...instead.map((each) => best(query, each.words)));
}

/** Lines on what a query asks for that the editor does not do, with what there is instead. */
export function notThere(query: string): readonly string[] {
  const asked = NOT_THERE.map(({ words, line }) => ({ line, named: best(query, words) }));
  const most = Math.max(...asked.map(({ named }) => named));
  // Text to speech has speech in it, which is about both: the longest name says which.
  return asked.filter(({ named }) => named > 2 && named === most).map(({ line }) => line);
}

/** The topics that have names, which a test holds against the pages there are. */
export const NAMED_TOPICS: readonly string[] = [...Object.keys(WORDS), ...INSTEAD];
