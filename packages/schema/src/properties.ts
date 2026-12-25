import type { Animation, PropertyValue, Value } from "./values.ts";

/**
 * What a value holds, which decides how it is checked, animated and edited. A color is `#rrggbb` or
 * `#rrggbbaa`. The vectors and `numbers` are lists of numbers: a vector has as many as it says, and
 * `numbers` any number of them. A `font` is the name of one, as people see it and code writes it.
 */
export type ValueType =
  | "number"
  | "angle"
  | "text"
  | "choice"
  | "boolean"
  | "asset"
  | "color"
  | "font"
  | "vec2"
  | "vec3"
  | "vec4"
  | "numbers";

/** How many numbers a vector has. */
export const VECTOR_LENGTHS: Readonly<Partial<Record<ValueType, number>>> = {
  vec2: 2,
  vec3: 3,
  vec4: 4,
};

/** What the parts of a vector are called when its description does not say. */
export const VECTOR_COMPONENTS: readonly string[] = ["x", "y", "z", "w"];

/**
 * The names a key with `interp: "preset"` can have, as the project format lists them with their
 * formulas. A name not among them goes linearly, and is a problem, not an error, so that an editor
 * that knows fewer names can still open what a newer one wrote.
 */
export const EASE_PRESET_NAMES = [
  "elasticIn",
  "elasticOut",
  "elasticInOut",
  "bounceIn",
  "bounceOut",
  "bounceInOut",
  "stepsStart",
  "stepsEnd",
] as const;

export type EasePresetName = (typeof EASE_PRESET_NAMES)[number];

/** The presets that go in steps, which have to say how many: `presetParams.steps`. */
export const STEP_PRESETS: ReadonlySet<string> = new Set<EasePresetName>([
  "stepsStart",
  "stepsEnd",
]);

/** `#rrggbb` or `#rrggbbaa`, the way colors are written everywhere in a project. */
export const COLOR_PATTERN = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * One property that can take a value or keys. This is plain data, so that it can cross a sandbox and
 * be handed to an AI tool as it is. Built-in properties, effects, scene parameters and code objects
 * all describe themselves this way.
 */
export interface PropertySpec {
  /** Stable within its object, and free of display names. */
  readonly path: string;
  readonly type: ValueType;
  /**
   * What a clip without this property uses. Missing where nothing fixed can stand in: a clip box
   * without a size follows the stage or its media.
   */
  readonly default?: Value;
  readonly min?: number;
  readonly max?: number;
  /** The range a control suggests while dragging. Not a check. */
  readonly softMin?: number;
  readonly softMax?: number;
  /** For showing and converting: world, deg, ratio, db, semitone, m, s, count (whole numbers). */
  readonly unit?: string;
  /** For choices. */
  readonly options?: readonly string[];
  /** False for what cannot have keys, such as a parameter that rebuilds the content. */
  readonly animatable?: boolean;
  /** Built-in properties find their name in the interface texts by path. */
  readonly name?: string;
  /** One level of grouping within an object. Deeper levels are child objects. */
  readonly group?: string;
  /** The name of every component of a vector. */
  readonly components?: readonly string[];
  /** Paths this property went by before. */
  readonly aliases?: readonly string[];
}

/** A set of properties inside something that stores curves, such as the transform of a clip. */
export interface ObjectDescriptor {
  /** Stable within its owner. The hierarchy is not part of it, so a new parent changes no path. */
  readonly id: string;
  readonly name?: string;
  /** A built-in kind of object brings its own properties and handles. */
  readonly type?: string;
  /** Only decides the place in the property tree. */
  readonly parent?: string;
  /** Ids this object went by before, so that the keys of a renamed object still count. */
  readonly aliases?: readonly string[];
  /** When it exists, in seconds on the clock of the clip. Missing means as long as the clip. */
  readonly spans?: readonly (readonly [number, number])[];
  /** A property that says whether it exists right now. */
  readonly presence?: string;
  /** In the order of the property tree. */
  readonly properties: readonly PropertySpec[];
}

type Described = Omit<PropertySpec, "path">;

const ratio = { type: "number", min: 0, max: 1, unit: "ratio" } as const;
const world = { type: "number", unit: "world" } as const;
const anchor = { type: "number", unit: "ratio", default: 0.5, softMin: 0, softMax: 1 } as const;
const size = { ...world, min: 0 } as const;
/** What a color has to be for there to be nothing of it: no stroke, no shadow, no background. */
export const TRANSPARENT = "#00000000";

/** Where on the picture a text goes, see `text.place`. */
export const TEXT_PLACES = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
] as const;

export type TextPlace = (typeof TEXT_PLACES)[number];

/** The font of a text that names none, which has all common characters. */
export const DEFAULT_FONT = "Noto Sans SC";

/**
 * How a text looks. Lengths are world units, of which the short side of the picture has 1080. What
 * has a color is there when its color is, and gone without: writing one color is enough, and
 * everything else about it has a value that looks right. What goes by something else of the text
 * has no fixed default, see `text.stroke.width`: `core/src/text/style.ts` works it out.
 */
const TEXT_DESCRIBED: Readonly<Record<string, Described>> = {
  "text.font": { type: "font", default: DEFAULT_FONT, animatable: false },
  /** A larger or smaller text over time is `transform.scale`: another size breaks other lines. */
  "text.size": {
    ...world,
    default: 72,
    min: 1,
    softMin: 12,
    softMax: 300,
    animatable: false,
  },
  /** A font with only one weight always shows that one. */
  "text.weight": { type: "number", default: 700, min: 100, max: 900 },
  "text.italic": { type: "boolean", default: false, animatable: false },
  "text.color": { type: "color", default: "#ffffff" },
  /** How lines of a text go against each other. Where the text is on the picture is its place. */
  "text.align": {
    type: "choice",
    default: "center",
    options: ["left", "center", "right"],
    animatable: false,
  },
  /** From one line to the next, as a multiple of the size. */
  "text.lineHeight": {
    type: "number",
    unit: "ratio",
    default: 1.3,
    min: 0.1,
    softMin: 0.8,
    softMax: 2.5,
    animatable: false,
  },
  /** Between characters, as a multiple of the size. */
  "text.spacing": {
    type: "number",
    unit: "ratio",
    default: 0,
    min: -1,
    softMin: -0.1,
    softMax: 1,
  },
  "text.stroke.color": { type: "color", default: TRANSPARENT, group: "stroke" },
  /** Without it, 0.12 of the size. It goes behind the text, so it takes nothing off the strokes. */
  "text.stroke.width": { ...size, group: "stroke" },
  "text.shadow.color": { type: "color", default: TRANSPARENT, group: "shadow" },
  "text.shadow.x": { ...world, default: 0, group: "shadow" },
  "text.shadow.y": { ...world, default: 4, group: "shadow" },
  "text.shadow.blur": { ...size, default: 12, group: "shadow" },
  "text.background.color": { type: "color", default: TRANSPARENT, group: "background" },
  "text.background.padding": { ...size, default: 16, group: "background" },
  "text.background.radius": { ...size, default: 12, group: "background" },
  /** One behind all of the text, or one behind each line. */
  "text.background.shape": {
    type: "choice",
    default: "block",
    options: ["block", "line"],
    animatable: false,
    group: "background",
  },
  /** The words that `emphasis` of the source names. */
  "text.emphasis.color": { type: "color", default: "#ffd84d", group: "emphasis" },
  "text.emphasis.scale": {
    type: "number",
    unit: "ratio",
    default: 1,
    min: 0.1,
    softMin: 0.5,
    softMax: 3,
    animatable: false,
    group: "emphasis",
  },
  /** The second text of the source. Without them: the font and color of the text, 0.6 of its size. */
  "text.second.font": { type: "font", animatable: false, group: "second" },
  "text.second.size": { ...world, min: 1, animatable: false, group: "second" },
  "text.second.color": { type: "color", group: "second" },
  "text.second.gap": { ...world, default: 8, animatable: false, group: "second" },
  /** With words that have moments: the color of the one that is being said, until the next one. */
  "text.speaking.color": { type: "color", default: TRANSPARENT, group: "spoken" },
  /** The color of those whose moment came. That of the one being said goes first. */
  "text.spoken.color": { type: "color", default: TRANSPARENT, group: "spoken" },
  /** How much larger a word gets when its moment comes, before it goes back. */
  "text.speaking.pop": {
    type: "number",
    unit: "ratio",
    default: 0,
    min: 0,
    max: 1,
    softMax: 0.3,
    animatable: false,
    group: "spoken",
  },
  /** Which part of the picture the text sticks to. `transform.x` and `y` go from there. */
  "text.place": {
    type: "choice",
    default: "center",
    options: TEXT_PLACES,
    animatable: false,
  },
  /** For what is on a track of captions: `none` leaves out how the track has them come and go. */
  "text.enter": {
    type: "choice",
    default: "track",
    options: ["track", "none"],
    animatable: false,
  },
  "text.exit": {
    type: "choice",
    default: "track",
    options: ["track", "none"],
    animatable: false,
  },
};

const DESCRIBED: Readonly<Record<string, Described>> = {
  /** Where the anchor is in the world: 0, 0 is the middle of the stage, and y goes down. */
  "transform.x": { ...world, default: 0, group: "position" },
  "transform.y": { ...world, default: 0, group: "position" },
  /** The size of the clip box. Without one the box follows the stage or the media. */
  "transform.width": { ...size, group: "size" },
  "transform.height": { ...size, group: "size" },
  /** Which point of the box sits at x and y, as a share of the box. */
  "transform.anchorX": { ...anchor, group: "anchor" },
  "transform.anchorY": { ...anchor, group: "anchor" },
  "transform.scale": { type: "number", unit: "ratio", default: 1 },
  /** Clockwise, and it does not wrap around: 720 is two turns. */
  "transform.rotation": { type: "angle", unit: "deg", default: 0 },
  opacity: { ...ratio, default: 1 },
  /** Decides how a clip box comes about, which is not something to change halfway through. */
  fit: {
    type: "choice",
    default: "contain",
    options: ["contain", "cover", "stretch", "fixed"],
    animatable: false,
  },
  /** How the picture of the clip goes onto what is below it, see the project format. */
  blend: {
    type: "choice",
    default: "normal",
    options: [
      "normal",
      "darken",
      "multiply",
      "colorBurn",
      "lighten",
      "screen",
      "colorDodge",
      "add",
      "overlay",
      "softLight",
      "hardLight",
      "difference",
      "exclusion",
      "hue",
      "saturation",
      "color",
      "luminosity",
    ],
  },
  ...TEXT_DESCRIBED,
  /** 0 leaves the sound as it is. */
  "audio.volume": { type: "number", unit: "db", default: 0, max: 24 },
  "audio.pan": { type: "number", default: 0, min: -1, max: 1 },
  "audio.pitch": {
    type: "number",
    unit: "semitone",
    default: 0,
    min: -24,
    max: 24,
    animatable: false,
  },
  /** Whether a clip at another speed sounds as high as its file. Off, it does as a tape does. */
  "audio.preservePitch": { type: "boolean", default: true, animatable: false },
  /**
   * The safe limiter at the very end of the master, after its volume: see the project format. Only
   * the master has these. Without `limit.on` it is on, in old projects too: this default
   * is the one place that says so.
   */
  "limit.on": { type: "boolean", default: true, animatable: false },
  "limit.ceiling": {
    type: "number",
    unit: "dbtp",
    default: -1,
    min: -12,
    max: 0,
    animatable: false,
  },
};

/** The properties of clips and tracks that the editor itself knows, by path. */
export const BUILT_IN_PROPERTIES: Readonly<Record<string, PropertySpec>> = Object.fromEntries(
  Object.entries(DESCRIBED).map(([path, spec]) => [path, { path, ...spec }]),
);

/** Whether a property changes over time. A list of numbers is a value, and it has `keys` too. */
export const isAnimation = (value: PropertyValue): value is Animation =>
  typeof value === "object" && value !== null && !Array.isArray(value) && "keys" in value;

/** Whether a property holds keys that its kind cannot have. */
export const cannotHaveKeys = (path: string, value: PropertyValue): boolean =>
  isAnimation(value) &&
  Object.hasOwn(BUILT_IN_PROPERTIES, path) &&
  BUILT_IN_PROPERTIES[path]?.animatable === false;

/** Only what the compositor really does belongs here: a control without an effect helps nobody. */
const VISUAL_PATHS = [
  "transform.x",
  "transform.y",
  "transform.width",
  "transform.height",
  "transform.anchorX",
  "transform.anchorY",
  "transform.scale",
  "transform.rotation",
  "opacity",
  "blend",
  "fit",
];

/** Where a clip with a picture sits in the world and how it shows. */
export const CLIP_VISUAL: ObjectDescriptor = {
  id: "visual",
  type: "clip.visual",
  properties: VISUAL_PATHS.map((path) => BUILT_IN_PROPERTIES[path] as PropertySpec),
};

/** A scene is laid out for its box, whatever size that is, so nothing has to fit in it. */
export const SCENE_VISUAL: ObjectDescriptor = {
  ...CLIP_VISUAL,
  properties: CLIP_VISUAL.properties.filter(({ path }) => path !== "fit"),
};

/**
 * Where a text sits and how it shows. Its height comes from what it says, so there is nothing to fit
 * and no height to set. `transform.width` is where its lines break: without it the box goes along
 * with the text, and as another width breaks other lines, it does not change over time.
 */
export const TEXT_VISUAL: ObjectDescriptor = {
  ...CLIP_VISUAL,
  properties: CLIP_VISUAL.properties
    .filter(({ path }) => path !== "fit" && path !== "transform.height")
    .map((spec) => (spec.path === "transform.width" ? { ...spec, animatable: false } : spec)),
};

/** How a text looks, next to where it is: a title on a track of pictures, or a caption. */
export const TEXT_STYLE: ObjectDescriptor = {
  id: "text",
  type: "clip.text",
  properties: Object.keys(TEXT_DESCRIBED).map((path) => BUILT_IN_PROPERTIES[path] as PropertySpec),
};

/**
 * What a clip of sound sounds like, a file or made by code: its volume and where it sits between
 * left and right, both with keys. Only what the mix really does belongs here.
 */
export const CLIP_SOUND: ObjectDescriptor = {
  id: "sound",
  type: "clip.sound",
  properties: ["audio.volume", "audio.pan"].map(
    (path) => BUILT_IN_PROPERTIES[path] as PropertySpec,
  ),
};

/**
 * What the master of a timeline takes besides its effects: its volume (keys on the time of the
 * timeline) and the safe limiter at its end.
 */
export const MASTER_SOUND: ObjectDescriptor = {
  id: "master",
  type: "mix.master",
  properties: ["audio.volume", "limit.on", "limit.ceiling"].map(
    (path) => BUILT_IN_PROPERTIES[path] as PropertySpec,
  ),
};

/**
 * What an element of a scene with a stable id offers, by `element.<id>.<path>`. Without a value the
 * element stays as its page has it, so colors have no default: the scene says what it starts with.
 * The position moves the element from where its page puts it, and turning and scaling go around the
 * middle of it.
 */
const ELEMENT_DESCRIBED: Readonly<Record<string, Described>> = {
  x: { ...world, default: 0, group: "position" },
  y: { ...world, default: 0, group: "position" },
  scale: { type: "number", unit: "ratio", default: 1 },
  rotation: { type: "angle", unit: "deg", default: 0 },
  opacity: { ...ratio, default: 1 },
  /** How far it gets blurred, in world units. */
  blur: { ...world, default: 0, min: 0 },
  color: { type: "color" },
  background: { type: "color" },
  fill: { type: "color" },
  stroke: { type: "color" },
};

const elementSpecs = (paths: readonly string[]): readonly PropertySpec[] =>
  paths.map((path) => ({ path, ...(ELEMENT_DESCRIBED[path] as Described) }));

/** What HTML and SVG elements offer, with paths of their own: see `ELEMENT_DESCRIBED`. */
export const ELEMENT_PROPERTIES: Readonly<Record<"html" | "svg", readonly PropertySpec[]>> = {
  html: elementSpecs(["x", "y", "scale", "rotation", "opacity", "blur", "color", "background"]),
  svg: elementSpecs(["x", "y", "scale", "rotation", "opacity", "fill", "stroke"]),
};

/**
 * Properties that are not built in but come from the content of a clip, or from its effects: those
 * of an effect are `effect.<id>.<parameter>`, see effects.ts.
 */
export const OPEN_PROPERTY_PREFIXES = ["param.", "object.", "element.", "effect."] as const;

/**
 * Built-in properties that the format had once and has no more: cropping is an effect now, and
 * the speed of a clip is its field `time`. A file that still has them opens without them, see the
 * project format.
 */
export const RETIRED_PROPERTIES: readonly string[] = [
  "crop.left",
  "crop.top",
  "crop.right",
  "crop.bottom",
  "time.speed",
];

/** The same for all that starts with one of these: how a text looks is `text.*` now. */
const RETIRED_PROPERTY_PREFIXES: readonly string[] = ["caption."];

/** Whether the format had a property once and has it no more. */
export const isRetiredProperty = (path: string): boolean =>
  RETIRED_PROPERTIES.includes(path) ||
  RETIRED_PROPERTY_PREFIXES.some((prefix) => path.startsWith(prefix));

/** Whether a path is one of a list of paths, where one that ends in `.*` is all that starts so. */
export const isPathAmong = (paths: readonly string[], path: string): boolean =>
  paths.some((one) => (one.endsWith(".*") ? path.startsWith(one.slice(0, -1)) : one === path));

/** What a track of captions takes, for the captions on it, see the project format. No keys. */
export const CAPTION_TRACK_PATHS: readonly string[] = ["text.*", "transform.*", "opacity"];

export const isKnownProperty = (path: string): boolean =>
  Object.hasOwn(BUILT_IN_PROPERTIES, path) ||
  OPEN_PROPERTY_PREFIXES.some((prefix) => path.startsWith(prefix));

/** What is wrong with a plain value of a built-in property, or undefined when it is fine. */
export function propertyValueProblem(path: string, value: unknown): string | undefined {
  if (!Object.hasOwn(BUILT_IN_PROPERTIES, path)) return undefined;
  return specValueProblem(BUILT_IN_PROPERTIES[path] as PropertySpec, value, path);
}

/**
 * What is wrong with a plain value for a description, said about `path`: what it has to be, as data,
 * so that whoever tells about it says it in their own words. See `describeValueIssue`.
 */
export type ValueIssue =
  | {
      readonly rule: "type";
      readonly path: string;
      readonly expects: "number" | "boolean" | "text" | "font" | "asset" | "color" | "numbers";
      /** How many numbers, for vectors. */
      readonly length?: number;
    }
  | { readonly rule: "min"; readonly path: string; readonly min: number }
  | { readonly rule: "max"; readonly path: string; readonly max: number }
  | { readonly rule: "choice"; readonly path: string; readonly options: readonly string[] };

/** What is wrong with a plain value for a description, said about `path`, or undefined. */
export function specValueIssue(
  spec: PropertySpec,
  value: unknown,
  path = spec.path,
): ValueIssue | undefined {
  switch (spec.type) {
    case "number":
    case "angle":
      if (typeof value !== "number") return { rule: "type", path, expects: "number" };
      if (spec.min !== undefined && value < spec.min) return { rule: "min", path, min: spec.min };
      if (spec.max !== undefined && value > spec.max) return { rule: "max", path, max: spec.max };
      return undefined;
    case "boolean":
      return typeof value === "boolean" ? undefined : { rule: "type", path, expects: "boolean" };
    case "choice":
      return spec.options?.includes(value as string)
        ? undefined
        : { rule: "choice", path, options: spec.options ?? [] };
    case "text":
      return typeof value === "string" ? undefined : { rule: "type", path, expects: "text" };
    case "font":
      return typeof value === "string" && value.trim() !== ""
        ? undefined
        : { rule: "type", path, expects: "font" };
    case "asset":
      return typeof value === "object" && !Array.isArray(value)
        ? undefined
        : { rule: "type", path, expects: "asset" };
    case "color":
      return typeof value === "string" && COLOR_PATTERN.test(value)
        ? undefined
        : { rule: "type", path, expects: "color" };
    case "vec2":
    case "vec3":
    case "vec4":
    case "numbers": {
      const length = VECTOR_LENGTHS[spec.type];
      const fits = Array.isArray(value) && (length === undefined || value.length === length);
      if (fits) return undefined;
      return { rule: "type", path, expects: "numbers", ...(length !== undefined && { length }) };
    }
  }
}

/** A value issue in words, for the problems of a project. */
export function describeValueIssue(issue: ValueIssue): string {
  const { path } = issue;
  switch (issue.rule) {
    case "min":
      return `${path} 不能小于 ${issue.min}`;
    case "max":
      return `${path} 不能大于 ${issue.max}`;
    case "choice":
      return `${path} 只能是：${issue.options.join("、")}`;
    case "type":
      switch (issue.expects) {
        case "number":
          return `${path} 要写成数字`;
        case "boolean":
          return `${path} 要写成 true 或 false`;
        case "text":
          return `${path} 要写成文字`;
        case "font":
          return `${path} 要写成字体的名字`;
        case "asset":
          return `${path} 要写成素材引用`;
        case "color":
          return `${path} 要写成 #rrggbb 或 #rrggbbaa`;
        case "numbers":
          return `${path} 要写成 ${issue.length ?? "一组"} 个数字`;
      }
  }
}

/** What is wrong with a plain value for a description, said about `path`, in words, or undefined. */
export function specValueProblem(
  spec: PropertySpec,
  value: unknown,
  path = spec.path,
): string | undefined {
  const issue = specValueIssue(spec, value, path);
  return issue && describeValueIssue(issue);
}
