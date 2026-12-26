# Scene runtime

Version 1: `"runtime": 1` in `scene.json`. What the code of a scene can rely on, and what it cannot. The same in Chinese: [scene-runtime.md](scene-runtime.md).

## Where scenes run

Every scene is a page of its own in a sandbox: no storage, no other page, no network. It reaches its own folder, `code/` and the assets it uses, and no camera, microphone or device. Requests are blocked and listed as problems; `WebSocket`, `EventSource`, `RTCPeerConnection` and `WebTransport` are there but throw when a connection is made, also in Workers and in sound code.

The viewport is the clip box, and 1 world unit is 1 CSS pixel. The page is laid out at that size and drawn with the pixels of the export, so text is sharp at any resolution. The clip's move, scale, rotation and opacity happen outside the page.

The size of the box is fixed when the clip starts. With keyframes on width or height the picture is laid out at the first size and stretched after that. After a change of width or height is saved, the scene opens again.

While it plays, the scene goes along the timeline by itself and draws each frame it gets to. When drawing cannot keep up, frames are left out, but code with state (`requestAnimationFrame`, timers) still runs for each of them, so the result is the same.

## `aq`

| | |
| --- | --- |
| `aq.runtime` | version of this interface |
| `aq.view` | `width`, `height`, `pixelRatio`, `format`, `language` |
| `aq.duration` | where the clip ends, in seconds of the clock that `aq.frame` gives. With the start of the clip cut off, that part counts too; what a transition shows past the end does not. It changes with the length of the clip without opening the scene again, and the callbacks of `aq.frame` run again: read there, a way out stays at the end. With a speed on the clip it is the last moment of the scene the clip gets to, and on a clip that starts over (`loop`) the end of one time around. The parts of a clip that is cut still read the end the whole had (`sourceEnd` of the clip), so every frame stays as it was and the way out plays only in the last part; a part whose end is trimmed ends there |
| `aq.asset(id)` | address of an asset. The editor finds the assets of a scene in its code, so `id` is written as a literal: `aq.asset("logo")`. An asset it does not have gives an empty address and a problem. Defaults of `asset` params count as used |
| `aq.frame(callback)` | calls back for each frame with the seconds; returns a function that stops it |
| `aq.object(id, options)` | an object with properties that take keyframes, see [objects](#objects-with-keyframes) |
| `aq.param(id, seconds?)` | the value of a param at that moment: the clip's value or keyframes, else the `default` in `scene.json`. Now, without `seconds` |

The page also has `lang`, `data-format` and the CSS variables `--aq-width`, `--aq-height`, `--aq-pixel-ratio`.

`pixelRatio` is how many pixels of the export one unit takes. It does not change with the quality of the preview or the size of a rendered frame. A `<canvas>` of the scene sets its pixels by it: `canvas.width = width * aq.view.pixelRatio`.

```js
// Fades out in the last half second, however long the clip is.
aq.frame((seconds) => {
  title.style.opacity = Math.min(1, (aq.duration - seconds) / 0.5);
});
```

## Built-in libraries

Module scripts import these by name, with nothing to download and no import map. They work offline, and are the same in the preview, the export and rendered frames.

| Import | For |
| --- | --- |
| `import { timeline } from "aq/kit"` | motion, type, charts, camera, themes and layout: topic `howto/scene-kit` |
| `import * as THREE from "three"` | 3D |
| `import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"` | parts of three, listed below |
| `import * as d3 from "d3"` | scales, shapes, layouts, maps |
| `import { animate, stagger } from "animejs"` | anime.js 5; `import anime from "animejs"` too |
| `import katex from "katex"` | formulas, with their styles and fonts |
| `import lottie from "lottie-web"` | Lottie animations, as SVG |

- The name stands in the `import` as it is: the editor looks for it in the code. A name that code puts together is not found.
- The timeline has the time, so a library is moved to a moment in `aq.frame`: anime.js with `animate(…, { autoplay: false })` and `seek(seconds * 1000)`, Lottie with `autoplay: false` and `goToAndStop(seconds * 1000)`, three by placing things by `seconds` and then `render`.
- An import map of the page goes first where it leads to a file of the project. One that leads to a CDN gets the built-in library in its place, in the version that is built in.
- A name without a version is the first version the editor came with, and stays that, so old scenes keep their looks. With a version: `aq/kit@1`, `three@0.188.0`. Another version goes into `code/` as a file, with an import map.
- Libraries that are not here (GSAP, Chart.js, PixiJS, MathJax) and CDN addresses do not work; the problem names what does it. An ES module in one file works from `code/`, by its relative path.

Parts of three, all under `three/addons/`:

- `environments/RoomEnvironment.js`
- `geometries/ConvexGeometry.js`, `geometries/ParametricGeometry.js`, `geometries/RoundedBoxGeometry.js`
- `lines/Line2.js`, `lines/LineGeometry.js`, `lines/LineMaterial.js`
- `loaders/SVGLoader.js`
- `math/ImprovedNoise.js`, `math/MeshSurfaceSampler.js`, `math/SimplexNoise.js`
- `objects/Reflector.js`
- `postprocessing/BokehPass.js`, `postprocessing/EffectComposer.js`, `postprocessing/OutputPass.js`, `postprocessing/RenderPass.js`, `postprocessing/ShaderPass.js`, `postprocessing/UnrealBloomPass.js`
- `utils/BufferGeometryUtils.js`

## Styles of the whole page

CSS on `html` and `body` does what it does in a browser, but for the last three:

- `opacity` on `html` fades the whole picture, with its background.
- Opacity, blend modes, filters, transforms, `clip-path` and masks on `body` are for what is in it, and the background of the page stays. That is the one of `html`, or without one that of `body`. With both, what has a negative `z-index` is mostly below that of `body`, out of sight.
- With the background: opacity and filters go on `html`, a camera move on an element as large as the picture that has the background itself.
- A scene that lets what is below it through has no background on `html` nor on `body`. With `aq/kit` that is `data-bg="none"` on `<html>`.
- Transforms, `clip-path`, masks and filters by `url()` do nothing on `html` (`page-style`); on `body` they do. `padding`, `margin`, `border` and `zoom` do nothing on `html` either.
- Without a background on `html`, that of a `body` that is smaller than the picture or has round corners goes no further than that, and stays where layout puts it, without `transform` or `translate`: a card in the middle is an element in `body`. Where only margins or its position leave a part free, or a canvas is at the back, it goes over all of the page. The page takes over neither the writing direction of `body` nor a background with `content-box`.
- Selectors say `body`, not `html > body`: the runtime has an element in between.

## Canvas

A picture is put together in layers: the background of the page, canvases at the back, all of the HTML, canvases in front. No canvas goes between two pieces of HTML.

- A `<canvas>` with nothing drawn before it, so that all text, pictures and elements with a background are over it, goes to the back. Particles with a title over them: the canvas first, the title with `position: relative` or `z-index`. The order is the one of CSS, so a canvas with `position: absolute` covers text without a position.
- `data-aq-layer="back"` puts it at the back whatever the page has. At the back is over the background of `body`, under that of any other element and under what has a negative `z-index`. So a background for the whole picture belongs on `body`; a canvas that the background of another element covers whole is the problem `canvas-hidden`.
- Every other canvas is in front. Where it covers HTML that was over it, that is the problem `canvas-layer`. Only its pixels do: its background, border, shadow and outline stay below that HTML, which shows where the canvas is transparent. Where too much overlaps to tell what goes where, those are not drawn at all: `position: relative` with `z-index: 1` on a title brings them back. The usual reason is an element as large as the picture behind it, whose background belongs on `body`. What has to be in between is drawn as SVG, or into the canvas.
- One thing is not as in a browser, on purpose: where the background of a canvas would cover text, or all of a picture, its background, border, shadow and outline are not drawn, only its pixels (`canvas-background`). That is a title without a position, written before a canvas that has `position: absolute` and a background. So it is with a canvas that has an `opacity` below 1, a `transform` or an animation, or is in something that has: a browser paints that over text without a position. The background on `body`, or `position: relative` with `z-index: 1` on the title, shows both. A canvas with a `z-index` needs a larger one on the title. Only its background counts: a border, a shadow or an outline over text is drawn.
- A title that fades does not take the background of the canvas along: it counts before it is there and after it is gone. Nor does text that something only passes on its way in: an animation or a transition that takes up to a second, runs once and ends where the page has the element counts as if it was there already, and the background covers the text for that moment, as in a browser. That background does come or go at once when a title moves over the canvas or away from it in a slower or repeated animation or by code, has no text for a while, like subtitles line by line, shows up from `visibility: hidden` or `display: none`, or loses a style like `transform` or `filter`.
- The same goes for a canvas in a `foreignObject` of an `<svg>`: shapes written before it are under it, those after it are over it.
- It goes by the structure of the page, not by one frame, so fading something changes no order. From 2000 elements on nothing is looked at, and a canvas without `data-aq-layer` is in front, with only its pixels: no background, no border.
- Position, size, translate, scale and opacity work on it, also those of elements around it. So do its own border, padding, background, `border-radius`, `box-shadow`, `outline`, `object-fit` and `object-position`, and `overflow` with `border-radius` on elements around it. `visibility`, its own or from around it, and `image-rendering: pixelated` or `crisp-edges` count too.
- Filters, blend modes, `clip-path`, masks, rotation, mirroring and 3D transforms do not, nor do a `corner-shape` that is not round, `overflow-clip-margin`, and functions other than `calc()`, `min()`, `max()` and `clamp()` in `border-radius` and `object-position` (`canvas-style`); drawn inside the canvas they do. The first four do work on its background and border, but where other content is over it, those are not drawn at all, except with a blur. One that is turned, mirrored or in 3D has none of its own styles from above, nor the clipping of what it is in. Text with the `mix-blend-mode` `difference` or `exclusion` does not find the color of a canvas at the back, whose background is left out then, with the same problem.
- Without a problem to say so: other blend modes and `backdrop-filter` do not find a canvas at the back either; canvases over each other in an element that fades do so one by one; the background of a see-through canvas shows through its pixels while HTML is over it, and changes the color of all that they fill; of canvases over each other with HTML on top, the pixels of a lower one cover the background of an upper one; a block with a background and a negative margin goes over the color of a canvas that has nothing else, and in the browser below it; `object-view-box` does nothing; round corners next to a visible scroll bar are a little off.
- When an element with a background fades with a canvas in it, what is behind the pixels shows through them halfway: the background of the canvas, or that of the element when the canvas has none. The background, border and shadow of the canvas fade with the element, as they should. Without a background on the element, nothing shows through.

## Objects with keyframes

Three kinds of things in a scene can have keyframes. They are kept on the clip and not in the code, so two clips of one scene have their own.

| | Path | How it gets there |
| --- | --- | --- |
| params | `param.<id>` | declared in `scene.json` |
| elements | `element.<id>.<property>` | every element with an `id` |
| objects of code | `object.<object>.<property>` | `aq.object` |

When a value changes while the scene stands still, it goes to that frame again and the callbacks of `aq.frame` run again. What `requestAnimationFrame` draws waits for the playhead to move.

### Objects of code

```js
const arm = aq.object("arm", {
  name: "手臂",
  properties: {
    x: { type: "number", unit: "world", default: 0, group: "position" },
    rotation: { type: "angle", default: 0, min: -180, max: 180 },
    tint: { type: "color", default: "#ffffff" },
    visible: true,
  },
});

aq.frame((seconds) => {
  const { x, rotation, tint } = arm.at(seconds);
  draw(x, rotation, tint);
});
```

- The id has letters, digits, `_` and `-`, with dots for levels: `rig.arm_l`. It is part of the path, so another id loses the keyframes, see [other names](#other-names). `name` is what people read. Names of properties have no dot.
- `type`: `number`, `angle`, `boolean`, `choice` (with `options`), `text`, `asset`, `color`, `vec2`, `vec3`, `vec4`, `numbers`. A bare value is short for its default: `visible: true`, `"#ff0000"` is a color, two to four numbers are a vector.
- Also: `default`, `min`, `max`, `softMin`, `softMax` (the range that dragging suggests), `unit` (`world`, `deg`, `ratio`), `name`, `group`, `components` (names of the parts of a vector), `animatable: false`, `aliases`.
- Of the object: `name`, `parent` (only where it shows), `spans` (when it is there, `[[0, 2], [5, 8]]`), `presence` (a property that is true or above 0 while it is there), `aliases`.
- `arm.at(seconds)` has every property at that moment, keyframes worked in. It is the same object each time.
- The same id again with the same description changes nothing; with another one it is replaced. All objects are there by the first frame; one that comes later works, with a problem that says so.
- Coordinates have their origin in the middle of the clip box, y down, in world units, so one set of keyframes does for wide and upright.
- At most 2000 objects, 10000 properties in all, 256 for one object.

### Handles on the picture

```js
aq.object("arm", {
  properties: {
    x: { type: "number", default: 0 },
    y: { type: "number", default: 0 },
    rotation: { type: "angle", default: 0 },
    length: { type: "number", default: 200, min: 0 },
  },
  bounds: (v) => [v.x - 60, v.y - 60, 120, 120],
  handles: (v) => [
    { kind: "move", id: "base", at: [v.x, v.y], bind: { x: "x", y: "y" } },
    { kind: "rotate", id: "turn", at: [v.x, v.y], radius: 80, bind: "rotation" },
    { kind: "scale", id: "tip", at: [v.x + v.length, v.y], center: [v.x, v.y], bind: "length" },
  ],
});
```

`bounds` and `handles` get the values of the moment and give plain data. While the clip is selected, people drag these handles on the preview, and the editor writes the property. `move` adds how far the pointer went, `rotate` how far it turned around `at`, `scale` multiplies by how much farther from `center` it is. `line`, `polyline` (`points`) and `circle` (`at`, `radius`) only show. `bind` names a `number` or `angle` property of the same object. Where an object has exactly one `move` handle and it is inside `bounds`, `[x, y, width, height]` or `[x, y, width, height, radius]`, people drag the object from anywhere in them, and a click shows its properties. Bounds around all of the clip leave both to the clip. Where bounds overlap, the object in front is taken. `radius` rounds the corners of the bounds, as `roundRect` of a canvas does, 0 without it and half of the short side at most, and leaves those corners to what is behind: a phone or a card has none, a person, a balloon or a bulb is all round with `Math.min(width, height) / 2`. The frame that people see stays square. `zIndex` says what is in front, as in CSS: a number or a function of the values like `bounds`, 0 without it, and the later object where it is the same. It only decides what people take: draw in the same order. A small object all within the bounds of the one in front, as a cup in a hand, is taken before it where their `zIndex` is the same, as without any; with a lower one it is hidden behind that, and is not taken. Where the picture of a scene is clear, people reach what is behind it, without anything registered; inside the `bounds` of an object they take the object, unless those go around all of the clip. At most 64 objects, 64 handles and 256 points show at once.

### Params

```js
aq.frame((seconds) => {
  title.textContent = aq.param("title", seconds);
  title.style.fontSize = `${aq.param("size", seconds)}px`;
});
```

Declared in `scene.json`, set on the clip as `param.<id>`. Ids have letters, digits, `_` and `-`. A param that is read only once, while the scene opens, shows no later change (`param-read-once`): it is read in `aq.frame`, or in `scene()` of `aq/kit`. The value of an `asset` param is `{ "asset": "<id>" }`.

### Elements

Every element whose `id` has only letters, digits, `_` and `-`:

| Property | HTML | SVG | Written to |
| --- | --- | --- | --- |
| `x`, `y` | yes | yes | CSS `translate`, from where the element is, in world units |
| `scale` | yes | yes | CSS `scale` |
| `rotation` | yes | yes | CSS `rotate`, degrees |
| `opacity` | yes | yes | CSS `opacity` |
| `blur` | yes | no | CSS `filter: blur()`, world units |
| `color`, `background` | yes | no | CSS `color`, `background-color` |
| `fill`, `stroke` | no | yes | CSS `fill`, `stroke` |

- Without a value the element is as the page has it. With one it is written with `!important` after the callbacks and animations, so it wins; taken away, the element's own style is back.
- `translate`, `rotate` and `scale` add to the element's `transform`, and take the place of its own property of the same name. `blur` takes the place of `filter`.
- Scale and rotation go around the middle of what one sees, whatever `transform-origin` says.
- Elements in a line of text, such as `<span>`, need `display: inline-block` to move.
- The editor lists up to 1000 elements that are there when the scene opens.

### Other names

Keyframes of an object or property that has another id now stay on the clip and do nothing, listed as a problem. `aliases` gives them back:

```js
aq.object("arm_l", {
  aliases: ["arm"],
  properties: { angle: { type: "angle", aliases: ["rotation"] } },
});
```

`property.rename` of `aq_edit` moves the keyframes to the new path: `object.arm.*` to `object.arm_l.*`, also with a change of unit.

## Time

The timeline has the time, frame by frame, and no real clock does. A scene opens at 0. The same project and frame give the same picture. These all follow:

- CSS animations and transitions, Web Animations with `finished`, `play` and `pause`, also in a shadow DOM; SMIL
- `requestAnimationFrame`, `setTimeout`, `setInterval`, `requestIdleCallback`, `AbortSignal.timeout`, `scheduler.postTask`
- `Date`, `performance.now` and the rest of `performance`, `document.timeline`, `Event.timeStamp`, `Temporal.Now`
- `Math.random`, `crypto.getRandomValues`, `crypto.randomUUID`, from a fixed seed

### Clips with a speed

A clip can go faster or slower. The time in the scene goes at that speed, and the code does nothing for it:

- CSS animations, Web Animations, SMIL and `aq.frame` are at that very moment, which can be between two frames, so slow motion is smooth.
- Timers and `requestAnimationFrame` run on whole frames of the scene only, the same as at its own speed: at half the speed each of them stays for two frames. Faster, all of them run and not all are shown.
- A moment of the scene looks the same at any speed.
- Backwards, the scene goes back frame by frame. Only the code of timers and `requestAnimationFrame` cannot: the scene runs from the start to the stretch that is wanted and keeps the pictures of its frames to show them backwards, so the preview waits a little there. What `aq.frame` or CSS animations can do is better done with those.
- Keyframes of params, objects and elements are on the clock of the clip. `aq.param(id, seconds)` still takes seconds of the scene.
- With `loop` on the clip the scene goes back to frame 0 after as many seconds as its param `duration` says, and its code starts over too, without any arithmetic. Where the end looks like the start, no seam shows.

### Going to a moment

Forward, code with timers or `requestAnimationFrame` runs frame by frame. Back:

| Code | Back |
| --- | --- |
| only CSS, Web Animations, SMIL, `aq.frame` | there at once, in any order |
| timers or `requestAnimationFrame` ran after that frame | the scene opens again and runs from the start; the old picture stays meanwhile |

So drawing that goes by the moment alone belongs in `aq.frame`. Its callback is synchronous, uses only the seconds it gets, and may skip or repeat frames. `Math.random()` in it gives the same numbers for the same frame.

### Pictures and fonts

Before a frame shows, its pictures are decoded and its fonts there, for up to three seconds (`content-timeout` after that). `loading="lazy"` does nothing.

## What is not the same every time

| | |
| --- | --- |
| time zone and language | "now" is fixed, but `getHours()`, `toLocaleString()` and the default of `Intl` go by the computer: `{ timeZone: "UTC" }` and a language make them the same |
| `<video>`, `<audio>`, Web Audio | real time. Footage and sound are clips of the timeline |
| GIF, APNG, animated SVG as a picture | real time |
| `animation-play-state` changed later | does nothing; `paused` from the start holds |
| `PerformanceObserver` | real time |
| keys of `crypto.subtle` | other ones each time |
| an `<iframe>` of the page | a clock of its own. Its content goes in `srcdoc`, and scripts in it do not run (`frame-scripts`): code belongs in the page of the scene |
| Paint and Audio Worklets | real time and chance (`worklet`) |
| a loop that waits, `while (Date.now() < end)` | the clock stands still, and the scene counts as stuck |

A Worker has a steady clock and chance of its own, but when its messages arrive is real time, so a picture that waits for one can differ (`worker-timing`). There is no `SharedWorker`. Going forward, the runtime waits one second at most for files and dynamic imports (`slow-work`).

## After code changes

The new scene opens beside the old one, goes to the moment and takes over once it has a picture. Code that does not parse (`SyntaxError`) does not take over: the last version that worked stays, and the error is a problem with its line. Code that throws while it runs does take over.

## Limits

- A scene gets no mouse and no keys. `focus()` does nothing.
- One whose code got stuck does not open again by itself, only when the user retries it or its code changes. One that another scene may have held up, or that got stuck before its code ran, does, and so does any in an export: three times at most.
- One that writes messages to the page around it in a flood, or takes the focus over and over, is taken away.
- A `<script>` that is never closed does not run.
- `showModal`, popovers and full screen are not in the picture.
- A folder of a scene has text only. Pictures and fonts are assets.
- The files of other scenes are out of reach; what two share is in `code/`.
- Paths stand in the page, the styles and the scripts as they are. A relative path in a CSS `url()` or `innerHTML` that code puts together is blocked; assets go by `aq.asset(id)`.
- `history` and `location.hash` are of no use.
- `preserveDrawingBuffer` of WebGL is on.

## Sound

Code of a sound has the same runtime version, in `sound.json`, and no page: its entry is an ES module in a Worker. It runs once and makes all of the sound.

```js
aq.sound(({ duration, frames, sampleRate, seed, params, output }) => {
  const samples = new Float32Array(frames);
  for (let at = 0; at < frames; at += 1) {
    samples[at] = 0.5 * Math.sin((2 * Math.PI * 440 * at) / sampleRate);
  }
  return samples;
});
```

| | |
| --- | --- |
| `aq.runtime` | version of this interface |
| `aq.sound(callback)` | what makes the sound, called once after the module ran; the last one counts; may be `async` |
| `duration` | seconds |
| `frames` | samples in each channel |
| `sampleRate` | 48000 now |
| `seed` | `param.seed`, a whole number |
| `params` | every `param.<id>`, with `duration` and `seed` |
| `output` | the output the clip chose, or `undefined` |

One `Float32Array` is mono, two of the same length are left and right. Shorter than `frames` ends in silence; longer, more than two channels or another type is a failure. Samples go from -1 to 1 and are cut there.

The same code, params, seed, rate and length give the same samples: `Math.random` comes from the seed, clocks are fixed. The result is kept, and made again when a file of `sounds/<id>/` or `code/` changes.

- Background music and sound effects come with the editor: `sound.add` with `template` puts a copy into the project (`howto/make-sound`).
- It reads its own folder and `code/`, and no assets.
- It runs for 60 seconds at most and makes up to 300 seconds.
- A sound that is not ready does not hold up the preview. One that failed is made again after its code changes.
