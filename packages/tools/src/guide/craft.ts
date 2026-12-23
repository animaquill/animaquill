import { TEMPLATES } from "@animaquill/scene-kit";
import type { ManualPage } from "./pages.ts";
import { KIT_GUIDE } from "./texts.ts";

/**
 * Pages on how a video is made and what makes it good, first in the table of contents. They give
 * advice, which the rest of the manual does not. Every batch in them runs on the sample project, and
 * every scene in the real runtime, wide, square and upright: see scene-kit/e2e/manual.spec.ts.
 */

const lines = (...parts: readonly string[]) => parts.join("\n");
const batch = (...operations: readonly object[]) => JSON.stringify(operations);

const HOOK = `<!doctype html>
<html data-theme="ink">
  <body>
    <div class="k-stage k-center" data-out="rise">
      <p class="k-eyebrow" data-in="fade">一分钟科普</p>
      <h1 class="k-display" id="title" data-param="title" data-fit data-in="rise" data-split="char"></h1>
    </div>
    <script type="module">import "aq/kit";</script>
  </body>
</html>
`;

const WHY = `<!doctype html>
<html data-theme="ink">
  <head>
    <style>
      svg { width: 100%; max-height: calc(560 * var(--u)); overflow: visible; }
      .wave { fill: none; stroke-width: 10; stroke-linecap: round; }
      .air circle { fill: var(--fg); }
    </style>
  </head>
  <body>
    <div class="k-stage" data-out="fade">
      <h2 class="k-title" data-in="rise"><span class="k-hl">蓝光</span>更容易被弹开</h2>
      <svg viewBox="0 0 1000 340">
        <path class="wave" stroke="#ff7a5c" d="M20 90 Q80 30 140 90 T260 90 T380 90 T500 90 T620 90 T740 90 T860 90 T980 90" data-draw data-at="0.6" data-for="1.6" />
        <path class="wave" id="blue" stroke="#4da3ff" d="M20 240 Q40 200 60 240 T100 240 T140 240 T180 240 T220 240 T260 240 T300 240 T340 240 T380 240 T420 240 T460 240" data-draw data-at="0.9" data-for="1.2" />
        <path class="wave" stroke="#4da3ff" d="M530 220 L640 140 M540 240 L680 240 M530 262 L640 330" data-draw data-at="2.1" data-for="0.5" data-stagger="0.08" />
        <g class="air"><circle cx="500" cy="240" r="24" data-in="pop" data-at="0.4" /></g>
      </svg>
      <p class="k-body" data-in="rise" data-at="2.4">波长短的光撞上空气分子，向四面八方散开。</p>
    </div>
    <script type="module">import "aq/kit";</script>
  </body>
</html>
`;

const COMPARE = `<!doctype html>
<html data-theme="paper">
  <body>
    <div class="k-stage" data-out="fade">
      <h2 class="k-title" data-in="rise">光走多远</h2>
      <div class="k-grid" data-in="rise" data-stagger="0.12" data-at="0.3">
        <div class="k-card"><b class="k-num">1</b><h3>正午</h3><p class="k-body">穿过薄薄一层大气</p></div>
        <div class="k-card"><b class="k-num">38</b><h3>日落</h3><p class="k-body">路程长了三十多倍</p></div>
      </div>
    </div>
    <script type="module">import "aq/kit";</script>
  </body>
</html>
`;

const NAME = `<!doctype html>
<html data-theme="ink" data-bg="none">
  <head>
    <style>
      .k-stage { justify-content: flex-end; }
      .k-card { align-self: flex-start; padding: calc(26 * var(--u)) calc(40 * var(--u)); border-left: calc(10 * var(--u)) solid var(--accent); }
    </style>
  </head>
  <body>
    <div class="k-stage">
      <div class="k-card" data-in="left" data-out="left">
        <h3 id="name" data-param="name"></h3>
        <p class="k-body" id="role" data-param="role"></p>
      </div>
    </div>
    <script type="module">import "aq/kit";</script>
  </body>
</html>
`;

const text = (id: string, name: string, value: string) => ({
  id,
  name,
  type: "text",
  default: value,
});
const page = (id: string, name: string, html: string, params: readonly object[] = []) => ({
  op: "scene.add",
  id,
  manifest: {
    name,
    entry: "index.html",
    runtime: 1,
    ...(params.length > 0 && { params }),
  },
  files: { "index.html": html },
});
const show = (scene: string, track: string, start: string, duration: string) => ({
  op: "clip.add",
  timeline: "main",
  track,
  start,
  duration,
  source: { kind: "scene", scene },
});

const templateLines = TEMPLATES.flatMap(({ id, group, about, duration, manifest }) => [
  "",
  `## ${id} (${group}, ${duration} s)`,
  about,
  ...manifest.params.map(({ id: param, type, options, default: value }) => {
    const kind = options ? `one of ${options.join(", ")}` : type;
    return `- ${param} (${kind}): ${JSON.stringify(value)}`;
  }),
]);

export const CRAFT_PAGES: readonly ManualPage[] = [
  {
    topic: "howto/start",
    title:
      "start here: a video from nothing, a change, a cut of footage, another format, step by step",
    text: lines(
      "# Start here",
      "",
      "Pages to go on with: howto/templates (scenes that are ready), howto/scene-kit (what a scene is written with), howto/look and howto/motion (what makes it good), howto/make-sound (music and sound effects that are ready), howto/cut-video, howto/portrait.",
      "",
      "## A video from nothing",
      "1. aq_project_status: format, frame rate, what is there, how this project looks.",
      "2. Split what is to be said into scenes of one idea each: a question or a surprise in the first 3 seconds, the explanation in 2 to 5 steps, one line to remember. 4 to 8 seconds a scene; the words on screen divided by 5 characters a second, plus 2 seconds, is the least.",
      "3. Pick one theme for all scenes (howto/scene-kit). Colors of your own go in code/theme.css, once, for every scene.",
      "4. One batch of aq_edit: scene.add for each scene, from a template or with files, and clip.add for each, end to end on one video track. With ids of your own, later operations can name them.",
      '5. Sound, in one batch too: music under all of it and an effect on what counts, sound.add with template "music" and "sfx" (howto/make-sound).',
      "6. aq_render_frames: an overview of all of it, then single frames of what is close together. aq_check_run at the end.",
      "",
      "Two scenes that make 11 seconds, in one batch; the ids of the timeline and track are those of a sample project:",
      batch(
        page("sky_hook", "天空为什么是蓝色的", HOOK, [
          text("title", "标题", "天空为什么是蓝色的？"),
        ]),
        page("sky_why", "蓝光被弹开", WHY),
        show("sky_hook", "track_video", "40", "4"),
        show("sky_why", "track_video", "44", "7"),
      ),
      "",
      "## A change to what is there",
      'aq_selection_read for what "this" is, aq_object_read for the clip and its scene. The smallest change that does it: a param of the clip (property.edit, param.<id>) for words and numbers, keyframes of element.<id> for where something is, aq_file_edit for the drawing. Everything else stays as it is.',
      "",
      "## A cut of footage: howto/cut-video",
      "",
      "## The same video in another format: howto/portrait",
    ),
  },
  {
    topic: "howto/look",
    title: "how to make it look good: hierarchy, color, space, one idea a scene, what people read",
    text: lines(
      "# How to make it look good",
      "",
      "- One idea in a scene. The drawing explains it, the words name it: a title of up to 12 Chinese characters or 6 words, and one sentence. Two sentences are two scenes.",
      "- Sizes differ by 1.5 times or more: k-display 150 u for one thing, k-title 80, k-body 44. Nothing to read under 28 u, and 36 upright: people watch on phones.",
      "- One accent, on the one thing to look at: the word, the bar, the ball. The rest is --fg and --muted. In a chart the bar that matters is --accent and the others one quiet color.",
      "- Everything to read is in a k-stage, which keeps clear of the edges and of the buttons of apps. Pictures and shapes may go over the edge, and a large one that does looks better than a small one in the middle. They stay clear of the words in every format: k-split puts the two side by side, and one above the other upright.",
      "- Fill the picture. A drawing takes half of it or more; a title alone gets a large shape beside it or particles behind it. Heights in vh fill an upright picture too. Lines are 6 u or thicker.",
      "- Line things up: left with left, on the same line from scene to scene. Center only what stands alone, such as a title or one number.",
      "- Numbers are large, with their unit small beside them (howto/scene-kit has one to copy). Names stand at the bar or the line, not in a legend.",
      "- Scenes of one video share the theme, the place of the title and the kind of shapes. What goes on from one scene to the next, such as a sun, stays where it was.",
      "- Not a slide: no lists of more than 4 lines, no box around everything, no clip art of emoji.",
      "",
      "A comparison that has all of that, to run as it is:",
      batch(
        page("sky_compare", "光走多远", COMPARE),
        show("sky_compare", "track_video", "40", "6"),
      ),
      "",
      "Two things are worth a look at every new scene in aq_render_frames: whether one sees in a second what it is about, and whether anything touches an edge or other words.",
    ),
  },
  {
    topic: "howto/motion",
    title: "how to make it move well: when things come, how long, eases, springs, holds, ways out",
    text: lines(
      "# How to make it move well",
      "",
      "- From the first frame there is something: the background, a shape, the start of the title. Something moves within 0.3 s.",
      "- A scene has three parts. In: 0.4 to 0.8 s for each thing, 0.05 to 0.12 s from one of a kind to the next, all there by about 2 s. Hold: long enough to read, characters divided by 5, in seconds. Out: the last half second.",
      "- In the order of reading: the title, the drawing, the words about it. Two things that are to be compared come together.",
      "- Come in fast and land softly: an ease that starts with out (outExpo, the default). Go with an in ease, the camera and anything that travels with inOut. Linear is for what turns or flows without end.",
      "- A spring (pop) for one small thing that should be noticed: a number, a badge, a ball. Titles and long text rise or fade.",
      "- 30 to 80 u is far enough. Longer ways look slow, or like a mistake.",
      "- The motion shows the idea: a line draws in the direction of the arrow, a bar grows from zero, light bounces where it hits. What only decorates stays slow and small (data-loop, particles).",
      "- While people read, only what is slow moves: sway, a drift of 2 to 4 % by a camera, dust.",
      "- Between scenes a cut on the beat is enough. Otherwise one kind of transition for the whole video, 0.3 to 0.5 s (howto/transitions); the scenes under it then need no way out of their own.",
      "",
      "In attributes, all of it is short (howto/scene-kit): data-in with data-split for the title, data-stagger for cards, data-draw for lines, data-count for numbers, data-along with data-settle for a ball that gets there and hops, data-out for the way out. The way out follows the end of the clip when somebody makes it longer.",
      "",
      'To follow words that are spoken or beats, give the moment as data-at, on the clock of the clip: a word at 12.4 on the timeline, in a clip that starts at 10, is data-at="2.4". Things land on a beat: something that takes 0.5 s to arrive starts 0.3 s before it.',
      "",
      "aq_render_frames shows motion as frames next to each other: a range of half a second with 12 pictures tells whether something jumps, overlaps on its way or comes too late.",
    ),
  },
  {
    topic: "howto/scene-kit",
    also: ["aq/kit", "howto/kit"],
    title:
      "aq/kit: what a scene is written with: attributes for motion, calls, themes, layout, charts",
    text: KIT_GUIDE,
  },
  {
    topic: "howto/templates",
    also: ["templates"],
    title: `scenes that are ready, with their params: ${TEMPLATES.map(({ id }) => id).join(", ")}`,
    text: lines(
      "# Templates",
      "",
      "Scenes that are ready, for scene.add: template in place of manifest and files, and params for its words and colors; what is left out stays as it is below. The scene is a copy in the project from then on: aq_file_edit changes its drawing, and each clip can set its params as param.<id>. All of them fit wide, square and upright.",
      ...templateLines,
      "",
      "One with its own words, and its clip:",
      batch(
        {
          op: "scene.add",
          id: "blink",
          template: "stat",
          params: { title: "人的一生要眨眼", number: "4.2", unit: "亿次" },
        },
        show("blink", "track_video", "40", "5"),
      ),
    ),
  },
  {
    topic: "howto/cut-video",
    title: "cutting footage: finding the cuts, closing gaps, cross-fades, a name over it, the end",
    text: lines(
      "# Cutting footage",
      "",
      "1. See it first: aq_timeline_read, then aq_render_frames over the range with a count of 12 to 24. The moments between two pictures that differ get another look, closer.",
      "2. aq_audio_analyze with silence finds pauses. A cut in a pause, 0.1 to 0.2 s after the last word, sounds natural.",
      "3. clip.split cuts, and a clip.remove with ripple takes the part out and moves the rest up; timeline.removeRange does both for a stretch of the whole timeline. Clips of picture and sound that are linked go together.",
      "4. A straight cut is the usual one. A cross-fade (join.add, 0.3 to 0.5 s) says that time or place changed; it needs that much of the files past the cut on both sides, or a still picture shows there.",
      '5. A name or a note over it is a scene with data-bg="none" on a track above the footage. The parts of the picture with a face stay free.',
      "6. At the end nothing is left over: the last clip ends where the timeline does. aq_project_status and aq_check_run show the length.",
      "",
      "A cut one second into the last clip of the sample project, and a name over the part after it for 4 seconds:",
      batch(
        { op: "clip.split", timeline: "main", clip: "clip_interview", at: "6" },
        { op: "track.add", timeline: "main", id: "track_names", kind: "video", name: "人名" },
        page("name_card", "人名条", NAME, [
          text("name", "名字", "林小满"),
          text("role", "身份", "大气物理研究员"),
        ]),
        show("name_card", "track_names", "6.3", "4"),
      ),
      "",
      "Music under a voice is 12 to 18 dB lower than it (howto/mixing).",
    ),
  },
  {
    topic: "howto/portrait",
    title: "upright and wide: 9:16 for phones, safe areas, what to change when the format changes",
    text: lines(
      "# Upright and wide",
      "",
      "The first format of the project is the shape of the picture: 1920×1080 is wide, 1080×1920 upright, 1080×1080 square. project.setFormats changes it for all timelines. A scene is laid out again at the new size by itself; clips with transform.x, transform.y or a size of their own, and keyframes of them, stay at the numbers they have and need new ones.",
      "",
      "What the kit does on its own: --u is 1/1080 of the short side, so type and gaps stay as large as they look. k-stage leaves 220 u at the top and 380 u at the bottom of 9:16 free, where apps put their tabs, buttons and caption. k-grid and k-split stack. fitText and data-fit allow a third line.",
      "",
      "What a scene does itself:",
      "- Sizes and places in u or %, in no pixels: calc(40 * var(--u)).",
      "- A drawing that is wide gets another shape upright, by its viewBox or by CSS: @media (max-aspect-ratio: 4/5) { … }. Diagrams go from left to right in one and from top to bottom in the other; connect finds the sides by itself.",
      "- A shape beside the words goes above them.",
      "- Less in a picture: 3 cards rather than 4, and shorter lines.",
      "",
      'From wide to upright: aq_render_frames of the wide one, project.setFormats, an overview of the upright one, and then only the scenes that broke. Footage that was wide fills an upright picture with fit "cover" and its middle: transform.x brings the face back into it.',
      "",
      "The sample project, upright at 30 frames a second:",
      batch({
        op: "project.setFormats",
        formats: [{ id: "portrait", name: "竖屏", width: 1080, height: 1920, fps: "30" }],
      }),
    ),
  },
];
