import type { SceneApiCode, SceneLoaderCode } from "@animaquill/core";
import { LIBRARIES, THREE_ADDONS, builtInInstead, isMissingAddon } from "@animaquill/scene-kit";

/**
 * What a scene says is wrong, in English for AI, by code: what happened, and what works instead.
 * Each has both, because a cause alone has a model guess at the rest. What they say is so, and not
 * an order, like all words here.
 */

/** `target` is what it is about, as the scene has it: a module, an address, an id. */
type Words = (target: string) => string;

const named = (target: string) => (target === "" ? "" : ` ${JSON.stringify(target)}`);

const NAMES = LIBRARIES.filter(({ pinned }) => !pinned).map(({ name }) => name);

/** What there is instead of something that is not there, when something does the same. */
const instead = (target: string) => {
  if (isMissingAddon(target)) {
    return `; this part of three is not built in: "three/addons/…" has only ${THREE_ADDONS.join(", ")}, and any other works as a single ES module file in code/, imported by its relative path`;
  }
  const code = builtInInstead(target);
  return code === undefined ? "" : `; what does this here: ${code}`;
};

export const SCENE_LOADER_TEXTS: Readonly<Record<SceneLoaderCode, Words>> = {
  "above-root": (target) =>
    `the path${named(target)} leaves the project; paths go from the file that has them, and a scene reaches its own folder and code/ (from scenes/<id>/: "../../code/x.js")`,
  "bad-import-map": () =>
    'the import map is not valid JSON, so none of its names work; it is written {"imports":{"name":"./file.js"}}',
  "bad-path": (target) =>
    `${named(target).trim() || "a path"} is no path of a file: a "/", "\\" or null is escaped inside a name; file names go as they are, with "/" between folders`,
  "bare-import": (target) =>
    `no module${named(target)}, so the script that imports it did not run; scenes can import ${NAMES.join(", ")}, and files of the project by a path that starts with ./ or ../${instead(target)}`,
  "base-tag": () =>
    "<base> has no effect in a scene: paths always go from the file that has them, so each path needs its folder in it",
  "css-import-cycle": (target) =>
    `the stylesheets import each other in a circle, and${named(target)} was left out there; what both need works in a third stylesheet that both import`,
  "external-url": (target) =>
    `scenes have no network:${named(target)} is blocked; files work from the scene folder or code/, media as assets with aq.asset("id"), and libraries by import (${NAMES.join(", ")})${instead(target)}`,
  "font-missing": (target) =>
    `the font${named(target)} could not be loaded, so its text shows in another font until the editor is online; exports and rendered pictures fail until then`,
  frameset: () =>
    "<frameset> does not work in a scene, and its frames do not show; elements placed with CSS (grid, position: absolute) do",
  "import-map-scopes": () =>
    '"scopes" of the import map has no effect; names under "imports" work, for all files of the scene',
  "library-missing": (target) =>
    `the built-in module${named(target)} is not loaded, so the script that imports it did not run; either the editor was offline and never had it (the scene starts again with it once online), or the code works out its name: a name written out, as in import * as x from ${JSON.stringify(target || "three")}, is found`,
  "missing-entry": () =>
    "the file that scene.json names as its entry is not in the scene folder, so nothing runs; entry is a path from the scene folder, usually index.html, and file.write makes the file",
  "missing-file": (target) =>
    `no file${named(target)}: paths go from the file that has them, a scene has its own folder and code/, and pictures, fonts and sound are assets, by aq.asset("id")`,
  "unclosed-script": () =>
    "a <script> is never closed, so it and all of the page after it are left out; it works with its </script>",
  "worker-import-cycle": (target) =>
    `modules of a worker import each other in a circle, and${named(target)} was left out there; a circle works on the page itself, or without one in the worker: what both need in a third module`,
};

export const SCENE_API_TEXTS: Readonly<Record<SceneApiCode, Words>> = {
  "canvas-background": (target) =>
    `the background of the canvas${named(target)} is left out, with its border and shadow, because it would cover text or a picture that comes before it; the background on <body> is under everything, and position: relative with z-index: 1 on the text, or more than the canvas has, puts that over the canvas`,
  "canvas-hidden": (target) =>
    `the canvas${named(target)} does not show: with data-aq-layer="back" it is under all of the HTML, and an element that is before it has a solid background over all of it; the same background on <body> is under the canvas`,
  "canvas-layer": (target) =>
    `the canvas${named(target)} is drawn over HTML that overlaps it: a canvas is under all of the text and pictures of the page, or over all of them; data-aq-layer="back" on the <canvas> puts it behind, over the background of <body> but under that of any other element, so a full-screen background goes on <body>; position: relative with z-index: 1 on the text puts that over the background of the canvas, whose pixels still go over it; what has to be between two pieces of HTML works as SVG`,
  "canvas-style": (target) =>
    `CSS filters, blend modes, clip-path, masks, rotation, mirroring and 3D transforms do nothing on the canvas${named(target)} or on what is around it, and neither do corner-shape, overflow-clip-margin and functions like round() in border-radius or object-position; the same drawn inside the canvas works (context.filter, context.clip, context.rotate, globalCompositeOperation), as do opacity, translate, scale, borders, border-radius, overflow and object-fit in CSS`,
  "capture-failed": () =>
    "the browser could not capture this frame, and the picture is the one before; large blurs and very large elements are the usual cause, and smaller ones work",
  "capture-timeout": () =>
    "the browser did not paint this frame in time, and the picture is the one before; it paints when the window of the editor is visible",
  "content-timeout": () =>
    "a picture or a font was not ready within 3 seconds, so the frame went on without it; smaller files load in time, and what is loaded before the first aq.frame is there from the start",
  "element-inline": (target) =>
    `the element${named(target && `#${target}`)} is inline, so position, rotation and scale do nothing to it; with display: inline-block they do`,
  "frame-scripts": () => "no script runs in an <iframe>; code runs in the page of the scene itself",
  focus: () =>
    "focus() does nothing: a scene never has the keyboard; how a focused element looks works with a class instead of :focus",
  "handle-bind": (target) =>
    `the handle${named(target)} binds what is no number of its object; bind takes the name of a property of the same aq.object, of type number or angle ("x", or { x: "x", y: "y" })`,
  "handle-bounds": (target) =>
    `the bounds of the object${named(target)} are not used; they are [x, y, width, height] or [x, y, width, height, radius of the corners] in numbers, with width, height and radius of 0 or more`,
  "handle-id": (target) =>
    `the id of the handle${named(target)} is not usable; an id has letters, digits, _ and - only, and is there once in an object`,
  "handle-kind": (target) =>
    `the handle${named(target)} is of a kind there is not; there are move, rotate, scale, and line, polyline and circle that only show`,
  "handle-object": (target) =>
    `handles are given for${named(target)}, which is not registered; the object works once aq.object("id", { … }) registered it`,
  "handle-point": (target) =>
    `a place or size in the handles of${named(target)} is no number, or too far from the picture; coordinates are numbers in scene units, with 0, 0 in the middle`,
  "handles-flood": () =>
    "the scene sent handles too often, and some are left out; handles and bounds given to aq.object go out by themselves at the right rate",
  "handles-too-many": (target) =>
    `more handles than the picture takes (${target || "handles"}), and the rest are left out; it takes 64 objects with 64 handles in all`,
  "missing-asset": (target) =>
    `aq.asset(${JSON.stringify(target)}) found no such asset or not its file, and gave an empty address; it takes the id of an asset of the project, written out in the code: an id that the code works out is not found`,
  "missing-param": (target) =>
    `aq.param(${JSON.stringify(target)}) reads a parameter that scene.json does not declare; it works with an entry in params of scene.json: { "id": ${JSON.stringify(target)}, "name": "…", "type": "…", "default": … }`,
  "object-alias": (target) =>
    `aliases of${named(target)} has an id that cannot be one or is taken; an alias is an earlier id that nothing else has now`,
  "object-churn": () =>
    "what the scene registers changes too often, so the editor knows only part of it; the same aq.object description on every frame keeps it settled",
  "object-components": (target) =>
    `components of the property${named(target)} are not used; they are one name for each part of the vector, all different`,
  "object-default": (target) =>
    `the default of the property${named(target)} does not fit its type, so an empty value applies; number and angle take a number, color "#rrggbb", vec2 [x, y], choice one of its options`,
  "object-id": (target) =>
    `aq.object cannot use the id${named(target)}, so the editor does not list it; an id has letters, digits, _ and -, with dots between levels, as "rig.arm_l"`,
  "object-late": (target) =>
    `the object${named(target)} registered after the first frame, so the editor cannot tell any more which keyframes belong to nothing; aq.object called as the page loads, or in the first aq.frame, is in time`,
  "object-parent": (target) =>
    `the parent of the object${named(target)} is not usable; it is the id of another registered object`,
  "object-presence": (target) =>
    `the presence of the object${named(target)} is not usable; it is the name of a boolean or number property of the same object`,
  "object-property": (target) =>
    `the property${named(target)} is left out; its name has letters, digits, _ and - only, its type is number, angle, boolean, choice, text, asset, color, vec2, vec3, vec4 or numbers, and a choice has options`,
  "object-property-twice": (target) =>
    `the property${named(target)} is there twice, and only the first counts; each name works once in an object`,
  "object-range": (target) =>
    `the range of the property${named(target)} is not used: min is above max; min is the smaller of the two`,
  "object-spans": (target) =>
    `the spans of the object${named(target)} are not used; each is [start, end] in seconds, start first`,
  "object-too-many": (target) =>
    `the scene registers more than the editor takes (${target || "objects"}), and the rest is left out; it takes ${2000} objects with 256 properties each and 10000 in all, and many alike work as one object with a numbers property`,
  "object-twice": (target) =>
    `two objects have the id${named(target)}, and only the first counts; each needs an id of its own`,
  "object-unstable": (target) =>
    `the description of the object${named(target)} keeps changing, so the editor stopped following it; the description is constant, and what changes over time comes from keyframes, read with .at(seconds)`,
  "page-style": () =>
    "transforms, clip-path, masks and filters by url() do nothing on <html> in the picture; they work on <body>, and on an element in it",
  "param-read-once": (target) =>
    `the parameter${named(target)} was read only as the scene opened, so later changes and keyframes do not show; aq.param(${JSON.stringify(target)}) read inside aq.frame follows them`,
  "slow-work": () =>
    "reading a file or loading a module took over a second, so its result can come some frames late; what is loaded at the top of a module with await, before the first frame, is always there",
  "too-many-problems": () =>
    "the scene had more problems than are kept, and the rest are not listed; the first ones are usually the cause of the others",
  "top-layer": (target) =>
    `${target || "the top layer"} puts an element where the picture does not reach, so it does not show; a normal element with position: absolute and a z-index does`,
  "worker-timing": () =>
    "the scene uses a Worker, whose answers come in real time, so a frame can differ from run to run; the same work done in aq.frame, or before the first frame, is always the same",
  worklet: () =>
    "the scene uses a worklet, whose time and random numbers do not follow the timeline, so frames can differ from run to run; the same drawn in a <canvas> or SVG in aq.frame does",
};

/** The words for what a scene said, also for a code of a later version. */
export function sceneProblemText(kind: "scene-loader" | "scene-api", params: object): string {
  const { code, target } = params as { readonly code?: string; readonly target?: unknown };
  const table: Readonly<Record<string, Words>> =
    kind === "scene-loader" ? SCENE_LOADER_TEXTS : SCENE_API_TEXTS;
  const words = code !== undefined && Object.hasOwn(table, code) ? table[code] : undefined;
  const about = typeof target === "string" || typeof target === "number" ? String(target) : "";
  if (words) return words(about.slice(0, 300));
  return kind === "scene-loader"
    ? `the scene could not load${code ? ` (${code})` : ""}${named(about)}`
    : `the scene used the runtime in a way it does not take${code ? ` (${code})` : ""}${named(about)}`;
}
