import { builtInPath } from "./names.ts";

/**
 * The libraries scenes can import by name, without a network and without a copy in the project.
 * Only what there is: `core`, `tools`, the runtime and the interface go by this, and none of them
 * gets any code of a library with it. `scripts/build.ts` makes the files.
 */
export interface SceneLibrary {
  /** What its files go by: the name and the version. */
  readonly id: string;
  /** What scenes import. It also goes with the version, `three@0.188.0`. */
  readonly name: string;
  /**
   * The name alone always means the version it first came with, so that a scene keeps looking the
   * way it did. A newer one is another entry of this list, only with its version, see `pinned`,
   * and this one stays.
   */
  readonly version: string;
  /** Only by its name with the version: the name alone means an older one. */
  readonly pinned?: true;
  /** As SPDX writes it. */
  readonly license: string;
  /** What it is for, in English, for AI. */
  readonly about: string;
  /** How scenes import it. */
  readonly example: string;
  /** What comes after the name, with its file, besides the name itself, which is `index.js`. */
  readonly parts?: Readonly<Record<string, string>>;
}

/** What comes with three besides itself, by its path in `three/addons/`. */
export const THREE_ADDONS = [
  "environments/RoomEnvironment.js",
  "geometries/ConvexGeometry.js",
  "geometries/ParametricGeometry.js",
  "geometries/RoundedBoxGeometry.js",
  "lines/Line2.js",
  "lines/LineGeometry.js",
  "lines/LineMaterial.js",
  "loaders/SVGLoader.js",
  "math/ImprovedNoise.js",
  "math/MeshSurfaceSampler.js",
  "math/SimplexNoise.js",
  "objects/Reflector.js",
  "postprocessing/BokehPass.js",
  "postprocessing/EffectComposer.js",
  "postprocessing/OutputPass.js",
  "postprocessing/RenderPass.js",
  "postprocessing/ShaderPass.js",
  "postprocessing/UnrealBloomPass.js",
  "utils/BufferGeometryUtils.js",
] as const;

const library = (from: Omit<SceneLibrary, "id">): SceneLibrary => ({
  id: `${from.name}@${from.version}`,
  ...from,
});

export const LIBRARIES: readonly SceneLibrary[] = [
  library({
    name: "aq/kit",
    version: "1",
    license: "AGPL-3.0-only",
    about: "timelines, text, numbers, paths, camera and particles that follow the timeline",
    example: 'import { timeline } from "aq/kit"',
  }),
  library({
    name: "animejs",
    version: "5.1.0",
    license: "MIT",
    about: "tweens",
    example: 'import { animate, createTimeline, stagger } from "animejs"',
  }),
  library({
    name: "d3",
    version: "7.9.2",
    license: "ISC",
    about: "charts and maps",
    example: 'import * as d3 from "d3"',
  }),
  library({
    name: "three",
    version: "0.188.0",
    license: "MIT",
    about: "3D",
    example: 'import * as THREE from "three"',
    parts: Object.fromEntries(
      THREE_ADDONS.flatMap((path) => [
        [`addons/${path}`, `addons/${path}`],
        // Where they are in the package, which is how older code has it.
        [`examples/jsm/${path}`, `addons/${path}`],
      ]),
    ),
  }),
  library({
    name: "katex",
    version: "0.19.1",
    license: "MIT",
    about: "formulas, with its styles and fonts",
    example: 'import katex from "katex"',
  }),
  library({
    name: "lottie-web",
    version: "5.13.0",
    license: "MIT",
    about: "animations from After Effects as Lottie JSON, drawn as SVG",
    example: 'import lottie from "lottie-web"',
  }),
];

export interface LibraryFile {
  readonly library: SceneLibrary;
  /** Where a scene has the file. */
  readonly path: string;
}

/** What a module specifier means of all this, or nothing when there is no such thing built in. */
export function libraryFileOf(specifier: string): LibraryFile | undefined {
  for (const each of LIBRARIES) {
    for (const name of each.pinned ? [each.id] : [each.id, each.name]) {
      if (specifier === name) return { library: each, path: builtInPath(each.id, "index.js") };
      if (!specifier.startsWith(`${name}/`)) continue;
      const part = specifier.slice(name.length + 1);
      if (each.parts && Object.hasOwn(each.parts, part)) {
        return { library: each, path: builtInPath(each.id, each.parts[part] as string) };
      }
    }
  }
  return undefined;
}

/** `from "three"`, `import "three"` and `import("three")`. */
const IMPORTED = /\b(?:from|import)\s*\(?\s*(["'`])([^"'`\s]+)\1/g;

/**
 * The libraries a text of code imports, by id. An import in a comment counts too, which only sends
 * a file too many. A name that code works out cannot be found here.
 */
export function librariesNamedIn(text: string): readonly string[] {
  const ids = new Set<string>();
  for (const [, , specifier] of text.matchAll(IMPORTED)) {
    const found = libraryFileOf(specifier as string);
    if (found) ids.add(found.library.id);
  }
  return [...ids].toSorted();
}

const TWEENS = 'import { timeline } from "aq/kit"';
const DRAWING = 'a <canvas> drawn in aq.frame, or import * as THREE from "three"';

const exampleOf = (name: string) =>
  LIBRARIES.find((each) => each.name === name && !each.pinned)?.example as string;

/** What people and models reach for, by a word of its name or address, with what there is for it. */
const INSTEAD: ReadonlyMap<string, string> = new Map([
  ...["gsap", "tweenmax", "tweenlite", "timelinemax", "scrolltrigger", "splittext"].map(
    (word) => [word, TWEENS] as const,
  ),
  ...["motion", "framer-motion", "popmotion", "velocity", "velocity-animate", "tween"].map(
    (word) => [word, TWEENS] as const,
  ),
  ...["anime", "animejs"].map((word) => [word, exampleOf("animejs")] as const),
  ...["d3", "d3js", "chart", "echarts", "highcharts", "plotly", "apexcharts", "recharts"].map(
    (word) => [word, exampleOf("d3")] as const,
  ),
  ...["three", "threejs", "babylonjs"].map((word) => [word, exampleOf("three")] as const),
  ...["katex", "mathjax", "mathjax-full"].map((word) => [word, exampleOf("katex")] as const),
  ...["lottie", "lottie-web", "lottie-player", "bodymovin", "dotlottie", "dotlottie-web"].map(
    (word) => [word, exampleOf("lottie-web")] as const,
  ),
  ...["pixi", "pixijs", "p5", "konva", "fabric", "paper", "paperjs", "phaser"].map(
    (word) => [word, DRAWING] as const,
  ),
]);

/** Addresses that bring code or styles, and not a picture that only has one of the words in it. */
const CODE_ADDRESS = /\.m?js\b|\.css\b|unpkg\.|jsdelivr\.|cdnjs\.|esm\.sh|esm\.run|skypack|jspm\./i;

/** A part of three, by its name in the package or its address anywhere: what comes after `addons/`. */
const ADDON =
  /(?:^|[/@.])three(?:js)?(?:[@./][^?#]*)?\/(?:addons|examples\/jsm?)\/([^?#]+)(?:[?#]|$)/i;

function addonIn(target: string): string | undefined {
  const path = ADDON.exec(target)?.[1];
  return path === undefined || /\.js$/i.test(path) ? path : `${path}.js`;
}

const isBuiltInAddon = (path: string) => (THREE_ADDONS as readonly string[]).includes(path);

/** How scenes import a part of three. Each is named after what it exports, but for one. */
function addonExample(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1, -".js".length);
  const what = name === "BufferGeometryUtils" ? `* as ${name}` : `{ ${name} }`;
  return `import ${what} from "three/addons/${path}"`;
}

/** Whether something is a part of three that is not among `THREE_ADDONS`: none of those replaces it. */
export function isMissingAddon(target: string): boolean {
  const addon = addonIn(target);
  return addon !== undefined && !isBuiltInAddon(addon);
}

/**
 * What a scene can write instead of a module or an address that it cannot have, as code: nothing
 * when there is nothing built in for it. The same for everybody, whatever language they read.
 */
export function builtInInstead(target: string): string | undefined {
  const isAddress = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target);
  if (isAddress && !CODE_ADDRESS.test(target)) return undefined;
  const addon = addonIn(target);
  if (addon !== undefined) return isBuiltInAddon(addon) ? addonExample(addon) : undefined;
  for (const word of target.toLowerCase().split(/[^a-z0-9-]+/)) {
    const instead = INSTEAD.get(word) ?? (word.startsWith("d3-") ? exampleOf("d3") : undefined);
    if (instead) return instead;
  }
  return undefined;
}
