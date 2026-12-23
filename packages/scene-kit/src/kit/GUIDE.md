# aq/kit

Motion, type, figures, camera, themes and layout for scenes, built in and offline. A scene is plain
HTML and CSS; `import "aq/kit"` in a module script brings the look (`data-theme`, the `k-` classes)
and the motion, as attributes and as calls.

- Times are **seconds** on the clock of the clip: `0.8`, never `800`. There is nothing to play.
- Lengths are in **u**, 1/1080 of the short side, so one number looks the same in 16:9, 9:16 and 1:1:
  in CSS `calc(40 * var(--u))`. Inside an `<svg>` they are units of its viewBox.
- Every frame depends on its time alone. For drawing of your own use `aq.frame((seconds) => …)`, and
  keep nothing from the frame before.

## A whole scene

`title` and `sub` are params of its `scene.json`: people change them, and give them keyframes.

```html
<!doctype html>
<html data-theme="ink">
  <head>
    <meta charset="utf-8" />
    <style>
      #sun {
        position: absolute; right: calc(-120 * var(--u)); top: calc(-160 * var(--u));
        width: calc(620 * var(--u)); aspect-ratio: 1; border-radius: 50%; background: var(--accent);
      }
    </style>
  </head>
  <body>
    <div id="sun" data-in="pop" data-loop="float" data-out="fade"></div>
    <div class="k-stage" data-out="rise">
      <p class="k-eyebrow" data-in="left">一分钟科普</p>
      <h1 class="k-display" id="title" data-param="title" data-fit data-in="rise" data-split="char"></h1>
      <p class="k-body" id="sub" data-param="sub" data-in="rise" data-at="0.9"></p>
    </div>
    <script type="module">import "aq/kit";</script>
  </body>
</html>
```

## Motion as attributes

| Attribute | |
| --- | --- |
| `data-in` | comes in: `rise fade left right pop wipe blur`; `left` is from the left |
| `data-out` | the same words, for the last half second of the clip, however long it gets |
| `data-at` `data-for` `data-ease` | when it starts, how long it takes, `outExpo`, `outBack(2)`, `soft`, `pop`, `bouncy`. Without `data-at` each comes 0.15 s after the one before it in the page; `"+0.5"` is 0.5 s after that one |
| `data-split="char"` (`word`, `line`) | its text comes in piece by piece |
| `data-stagger="0.1"` | what is in it comes in one after the other, for lists and cards; with `data-split`, the gap between pieces |
| `data-draw` | draws the lines of SVG, or all those in it |
| `data-count` | the first number in its text runs up to what is written, `about 128,400 people` too; `data-from`. The rest stays as it is |
| `data-along="#path"` | moves along a path of SVG; `data-turn` points it where it goes, `data-settle` lets it hop at the end |
| `data-loop` | `float pulse spin` for as long as the clip is; `data-period` seconds |
| `data-param="id"` | its text is that param of the scene, and follows it |
| `data-fit` | its type gets smaller until the text fits; `data-fit="190"` starts at 190 u |

Attributes and calls go together, also for one element. What needs a loop, data or a camera is code.

A large number with its small unit, on one line in every format:

```html
<p class="k-num" data-fit="300" data-count>384,400<span style="font-size: 0.3em"> 公里</span></p>
```

## Motion as calls

Put all of it in `scene(() => { … })`: it runs again when an `aq.param` it read changes, and what it
did to the page is taken back first. Write text first, then `fitText`, then `splitText`.

```html
<!doctype html>
<html data-theme="paper">
  <head>
    <meta charset="utf-8" />
    <style>
      .row { display: grid; grid-template-columns: 5em 1fr 3em; align-items: center; gap: calc(24 * var(--u)); }
      .bar { height: calc(56 * var(--u)); border-radius: calc(12 * var(--u)); background: var(--series-1); }
      .row:first-child .bar { background: var(--accent); }
    </style>
  </head>
  <body>
    <div class="k-stage">
      <h2 class="k-title" data-in="rise">每天睡多久</h2>
      <div id="rows"></div>
    </div>
    <script type="module">
      import { scene, timeline, stagger, countUp, leave } from "aq/kit";
      const DATA = [["长颈鹿", 2], ["大象", 4], ["人", 8], ["考拉", 20]];
      scene(() => {
        for (const [name, hours] of DATA) {
          const row = document.createElement("p");
          row.className = "row";
          row.innerHTML = `<span>${name}</span><i><i class="bar" style="display:block;width:${hours * 5}%"></i></i><b class="k-num"></b>`;
          rows.append(row);
          countUp(row.lastChild, { to: hours, at: 0.5, duration: 1 });
        }
        timeline()
          .add(".row", { x: [-40, 0], opacity: [0, 1], delay: stagger(0.1) }, 0.3)
          .add(".bar", { scaleX: [0, 1], transformOrigin: "0 50%", delay: stagger(0.1) }, 0.5);
        leave(".k-stage");
      });
    </script>
  </body>
</html>
```

Targets are a selector, an element or a list. A tween is `{ y: [from, to] }` for `x y scale scaleX
rotate opacity color filter clipPath width` and any property of CSS, with `duration delay ease loop
alternate`; `transformOrigin`, where it grows from, holds from the start. `at` is seconds, `"+=0.2"`
after everything, `"<"` the end and `"<<"` the start of the one before, or `"name+=0.3"`; without it,
after everything. Eases are `in` `out` `inOut` with `Quad Cubic Quart Expo Sine Back Elastic Bounce`,
`"linear"`, and `springs.soft`, `springs.pop`, `springs.bouncy`, which bring their own duration.

<!-- calls -->
- `scene(build)` Builds the scene, and builds it again when a parameter that `build` read has another value.
- `timeline({ duration = 0.8, ease = "outExpo" })` A timeline that follows the clip by itself.
  - `.add(targets, { duration = 0.8, delay = 0, ease = "outExpo", loop = 0, alternate, loopDelay = 0, reversed }, at)` Moves targets.
  - `.set(targets, values, at)` Sets values from one moment on, without a move.
  - `.label(name, at)` Names a moment, to use as a position.
- `stagger(step, { from = "first", grid, axis = "x"|"y", start = 0, ease })` One after the other.
- `spring({ bounce, duration })` A spring.
- `splitText(el, options)` Takes the text of an element apart, to move its parts.
- `fitText(el, { max = 180, min = 44, lines = 2 })` The largest type size at which the text fits the width of its element, in no more than `lines` lines, and the `.k-stage` it is in fits the picture.
- `phrases(el)` Makes the lines of running text break between words only.
- `countUp(el, { from = 0, to, at = 0, duration = 1.2, ease = "outExpo", digits, separator = ",", prefix, suffix })` A number that runs up, or down, to its value.
- `drawPath(path, { at = 0, duration = 1.2, ease = "inOutCubic" })` Draws lines as if by hand.
- `followPath(el, path, { at = 0, duration = 1.2, ease = "inOutCubic" })` Moves something along a path, by its middle; a shape of SVG that is drawn around 0,0 by that point.
- `morphPath(path, to, { at = 0, duration = 1.2, ease = "inOutCubic" })` Turns a path into another.
- `connect(from, to, { at = 0, duration = 1.2, ease = "inOutCubic", line = "curve"|"straight"|"elbow", arrow, gap = 14 })` Draws an arrow from one element to another, for a diagram out of boxes of HTML.
- `camera(world)` The camera over a `.k-world`, a layer that can be larger than the picture.
  - `.to({ x, y, zoom, rotate }, { at, duration = 1.4, ease = "inOutCubic" })` Moves to a view.
  - `.focus(el, { at, duration = 1.4, ease = "inOutCubic", padding })` Moves until an element fills the picture, with `padding` around it, as a share of the picture; default 0.15.
  - `.reset({ at, duration = 1.4, ease = "inOutCubic" })` Back to where it started.
- `progress(seconds, at, duration, ease)` How far something is at a moment.
- `mix(a, b, progress)` From `a` to `b`, by a progress of 0 to 1.
- `random(seed)` Random numbers from 0 to 1 that are the same every time.
- `particles(canvas, { count = 120, seed = 1, look = "dust"|"snow"|"stars"|"bubbles"|"confetti", colors, speed = 1, draw })` Particles on a canvas, which goes behind the page.
- `leave(targets, { before = 0.5, x = 0, y, scale = 1, ease = "inCubic", stagger = 0 })` Fades things out at the end of the clip, on top of whatever else moves them.
- `sway(targets, { x = 0, y = 10, rotate = 0, scale = 0, period = 5 })` Keeps something gently in motion for as long as the clip is.
<!-- /calls -->

`particles` go on `<canvas class="k-fill">`. `connect` needs boxes at least 80 u apart. A camera moves
over `<div class="k-world">`. Give numbers that run the class `k-num`; they
show their first value from the start, so let them fade in with what they measure.

An element with an `id` can also get keyframes in the editor. Position, scale and rotation add to
those of the kit; opacity and filter take their place.

## Look

`<html data-theme="…">`: `ink` navy and amber · `paper` cream and vermilion, serif titles · `mono`
black on white · `mint` fresh green · `candy` playful pink · `blueprint` blue grid, yellow.
`data-bg="none"` for a scene over a video. A file `code/theme.css` with `:root { --accent: … }`
changes them in every scene.

Colors come from the theme: `--bg --bg-2 --fg --muted --accent --accent-2 --on-accent --card --line
--shadow`, and `--series-1` to `--series-8` for charts. Also `--radius --font-display --font-body`.

| Class | |
| --- | --- |
| `k-stage` | the safe area, one column, centered from top to bottom; `k-center` also centers it across. Everything to read goes in one of these |
| `k-display` `k-title` `k-body` `k-caption` `k-eyebrow` `k-num` | sizes 150, 80, 44, 33 u; a few words over a title; numbers |
| `k-split` | words beside a drawing, `<div class="k-split"><div>words</div><svg …></svg></div>`; the drawing goes below when upright |
| `k-grid` `k-card` | 2 to 4 columns that stack when upright; a card, with a `k-num` or a small `svg` first |
| `k-hl` `k-rule` | highlighted words, a short accent line |
| `k-fill` `k-world` `k-path` | as large as the picture; what the camera moves; a stroke in the accent |

Styles of the scene win over these. Two things to keep apart:

- Large shapes and words. A shape with `position: absolute` knows nothing of the words, which are in
  another place in every format; `k-split` keeps the two apart. Behind words only what is faint.
- Heights in `u` and the format. `46vh` is as much of a wide picture as of an upright one, for a
  chart or a drawing that should fill its part.
