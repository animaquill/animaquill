# aq/kit

Motion, type, figures, camera, themes and layout for scenes. Offline, nothing to install:
`import { scene, timeline } from "aq/kit"`. Plain HTML and CSS for everything else.

- Times are **seconds** on the clock of the clip. `duration: 0.8`, never `800`.
- Lengths are in **u**, 1/1080 of the short side, so one number looks the same in 16:9, 9:16 and 1:1:
  `y: 40`, `width: [0, 500]`, and in CSS `calc(40 * var(--u))`. Inside an `<svg>` they are units of
  its viewBox.
- Nothing to play or update. Every frame depends on its time alone, in any order. For your own
  drawing use `aq.frame((seconds) => …)`; never keep a value from the frame before.
- Targets are a selector, an element or a list.
- Put everything in `scene(() => { … })`. It runs again when an `aq.param` it read changes; what it did
  to the page is taken back first, so never clean up.

## A whole scene

```html
<!doctype html>
<html data-theme="ink">
  <head>
    <meta charset="utf-8" />
    <style>
      #sun {
        position: absolute; right: 0; top: 0; translate: 30% -30%;
        width: calc(620 * var(--u)); aspect-ratio: 1; border-radius: 50%;
        background: var(--accent);
      }
    </style>
  </head>
  <body>
    <div id="sun"></div>
    <div class="k-stage">
      <p class="k-eyebrow">一分钟科普</p>
      <h1 class="k-display" id="title"></h1>
      <p class="k-body" id="sub">一分钟看懂瑞利散射</p>
    </div>
    <script type="module">
      import { scene, timeline, stagger, springs, fitText, splitText, sway, leave } from "aq/kit";
      scene(() => {
        title.textContent = aq.param("title"); // text first, then fit, then split
        fitText("#title", { max: 190 });
        const { chars } = splitText("#title");
        timeline()
          .add("#sun", { scale: [0, 1], ease: springs.soft }, 0)
          .add(".k-eyebrow", { x: [-40, 0], opacity: [0, 1] }, 0.2)
          .add(chars, { y: ["0.7em", 0], opacity: [0, 1], ease: springs.pop, delay: stagger(0.05) }, 0.3)
          .add("#sub", { y: [30, 0], opacity: [0, 1] }, 0.9);
        sway("#sun", { y: 8 });
        leave(".k-stage > *", { stagger: 0.05 });
      });
    </script>
  </body>
</html>
```

## Calls

| Call | What it does |
| --- | --- |
| `timeline({ duration = 0.8, ease = "outExpo" })` | `.add(targets, { prop: [from, to], duration, delay, ease, loop, alternate }, at)`, `.set(targets, values, at)`, `.label(name, at)`. `at`: seconds, or `"+=0.2"` after everything, `"<"` end and `"<<"` start of the one before, `"name+=0.3"`; default after everything |
| properties | `x y scale scaleX rotate opacity color backgroundColor filter clipPath width` and any CSS property. Always `[from, to]`; more values are steps. `"100%"`, `"0.7em"` work too |
| `stagger(0.05, { from: "center" })` | one after the other, as `delay`; `from`: first, last, center, random; `stagger([-8, 8])` spreads values |
| `springs.soft` `.pop` `.bouncy`, `spring({ bounce, duration })` | as `ease`; bring their own duration |
| eases | `in` `out` `inOut` + `Quad Cubic Quart Expo Sine Back Elastic Bounce`, `"linear"`, `"outBack(2)"` |
| `fitText(el, { max = 180, min = 44, lines = 2 })` | largest type that fits, one size for a list; breaks lines between words (3 lines when upright) |
| `splitText(el, { mask })` | `{ chars, words, lines }` to move. `mask: true` with `y: ["100%", "0%"]` lets them rise out of the line |
| `phrases(el)` | lines break between Chinese words; `k-` text classes do this already |
| `countUp(el, { from = 0, to, at, duration = 1.2, digits, separator, prefix, suffix })` | number that runs; give `el` the class `k-num`; `separator: ""` for years |
| `drawPath(path, { at, duration = 1.2, ease, stagger })` | draws any SVG outline |
| `followPath(el, path, { at, duration, rotate })` | moves something along a path |
| `morphPath(path, toPathOrD, { at, duration })` | one shape into another |
| `connect(a, b, { at, duration, line, arrow, gap })` | arrow between two HTML boxes in a row or a column, at least 80 u apart (`gap` of what they are in); `line`: curve, straight, elbow |
| `camera().to({ x, y, zoom, rotate }, { at, duration = 1.4 })` `.focus(el, { at, padding })` `.reset({ at })` | moves over `<div class="k-world">`; without `at` after the move before |
| `particles(canvas, { look, count = 120, seed, colors, speed, draw })` | `look`: dust, snow, stars, bubbles, confetti; `colors: ["var(--accent)"]`; behind the page. `<canvas class="k-fill">` |
| `leave(targets, { before = 0.5, y = -30, x, scale, stagger })` | fades out before the end of the clip, however long it gets |
| `sway(targets, { y = 10, x, rotate, scale, period = 5 })` | gentle motion that never stops |
| `progress(seconds, at, duration, ease)`, `mix(a, b, p)`, `random(seed)` | for `aq.frame` |

An element with an `id` can also get keyframes in the editor. Position, scale and rotation add to
those of the kit; opacity and filter replace them.

## Look

`<html data-theme="…">`: `ink` navy and amber · `paper` cream and vermilion, serif titles · `mono`
black on white · `mint` fresh green · `candy` playful pink · `blueprint` blue grid, yellow.
`data-bg="none"` for a scene over a video. A name at the bottom of it: `.k-stage { justify-content:
flex-end }` and a `.k-card { align-self: flex-start }` in it.

Use the variables, never colors of your own: `--bg --bg-2 --fg --muted --accent --accent-2 --on-accent
--card --line --radius --shadow --font-display --font-body`, `--series-1` to `--series-8` for charts (label
the marks directly; bars grow in `"%"` of their track, which fits any format). A file `code/theme.css` with `:root { --accent: … }` changes them in every scene.

| Class | |
| --- | --- |
| `k-stage` | the safe area, one column, centered vertically; `k-center` also centers it across. Everything to read goes in here |
| `k-display` `k-title` `k-body` `k-caption` `k-eyebrow` `k-num` | sizes 150, 80, 44, 33 u; a few words over a title; numbers |
| `k-grid` `k-split` `k-card` | columns that stack when upright; a card, with an optional `k-num` first, such as 3 or 1957 |
| `k-hl` `k-rule` | highlighted words, a short accent line |
| `k-fill` `k-world` `k-path` | as large as the picture; what the camera moves; a stroke in the accent |

Styles of the scene always win over these.

## Taste

One idea per scene. Something moves in the first 0.3 s, all is there by about 2 s, then hold: a second
per 4 to 5 characters. Move 30 to 80 u, stagger 0.04 to 0.12. One accent. No type under 28 u.
