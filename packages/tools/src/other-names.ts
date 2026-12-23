import { BUILT_IN_PROPERTIES } from "@animaquill/schema";
import { didYouMean, plain } from "./similar.ts";

/**
 * What other tools call things: CSS, After Effects, Premiere and 剪映. A model that knows those
 * writes their names here, and by letters alone `text.fontSize` is closer to `text.font` than to
 * the `text.size` it means. Names are without case and separators, see `plain`.
 */

const SCALE =
  "transform.scale (it scales both ways; transform.width and transform.height size each)";
const VOLUME = "audio.volume (in dB: 0 leaves it as it is, -6 is half)";
const ANCHOR = "transform.anchorX and transform.anchorY (0 to 1 of its box)";
const POSITION = "transform.x and transform.y (its anchor, from the center of the picture)";
const WEIGHT = "text.weight";

/** What a property goes by, where one of ours does it. */
const PROPERTIES: Readonly<Record<string, string>> = {
  x: "transform.x",
  y: "transform.y",
  left: "transform.x (its anchor, from the center of the picture)",
  right: "transform.x (its anchor, from the center of the picture)",
  top: "transform.y (its anchor, from the center of the picture; down is more)",
  bottom: "transform.y (its anchor, from the center of the picture; down is more)",
  position: POSITION,
  positionx: "transform.x",
  positiony: "transform.y",
  posx: "transform.x",
  posy: "transform.y",
  translate: POSITION,
  translatex: "transform.x",
  translatey: "transform.y",
  offsetx: "transform.x",
  offsety: "transform.y",
  width: "transform.width",
  height: "transform.height",
  size: "transform.width and transform.height, or for a text text.size",
  scale: "transform.scale",
  scalex: SCALE,
  scaley: SCALE,
  zoom: "transform.scale",
  rotation: "transform.rotation",
  rotate: "transform.rotation",
  angle: "transform.rotation",
  anchor: ANCHOR,
  anchorpoint: ANCHOR,
  transformorigin: ANCHOR,
  origin: ANCHOR,
  alpha: "opacity (0 to 1)",
  transparency: "opacity (0 to 1, 1 is solid)",
  blendmode: "blend",
  mixblendmode: "blend",
  blendingmode: "blend",
  objectfit: "fit",
  volume: VOLUME,
  gain: VOLUME,
  audiogain: VOLUME,
  loudness: VOLUME,
  audiolevel: VOLUME,
  level: VOLUME,
  pan: "audio.pan",
  balance: "audio.pan",
  panning: "audio.pan",
  pitch: "audio.pitch",
  color: "text.color (a color clip has it in source.color)",
  fill: "text.color (a color clip has it in source.color)",
  textcolor: "text.color",
  fontcolor: "text.color",
};

/** The same for how a text looks: under `text.`, or on its own where no other property has it. */
const TEXTS: Readonly<Record<string, string>> = {
  fontsize: "text.size",
  fontfamily: "text.font",
  font: "text.font",
  typeface: "text.font",
  fontweight: WEIGHT,
  bold: `${WEIGHT} (700 is bold)`,
  fontstyle: "text.italic",
  textalign: "text.align",
  alignment: "text.align",
  justify: "text.align",
  justification: "text.align",
  textalignment: "text.align",
  lineheight: "text.lineHeight",
  leading: "text.lineHeight",
  linespacing: "text.lineHeight",
  letterspacing: "text.spacing",
  tracking: "text.spacing",
  kerning: "text.spacing",
  characterspacing: "text.spacing",
  stroke: "text.stroke.color and text.stroke.width",
  outline: "text.stroke.color and text.stroke.width",
  border: "text.stroke.color and text.stroke.width",
  strokewidth: "text.stroke.width",
  outlinewidth: "text.stroke.width",
  webkittextstroke: "text.stroke.color and text.stroke.width",
  strokecolor: "text.stroke.color",
  outlinecolor: "text.stroke.color",
  background: "text.background.color",
  backgroundcolor: "text.background.color",
  boxcolor: "text.background.color",
  padding: "text.background.padding",
  textshadow: "text.shadow.color, text.shadow.x, text.shadow.y and text.shadow.blur",
  shadow: "text.shadow.color, text.shadow.x, text.shadow.y and text.shadow.blur",
  dropshadow: "text.shadow.color, text.shadow.x, text.shadow.y and text.shadow.blur",
  highlight: "text.emphasis.color, for the words in emphasis of its source",
  highlightcolor: "text.emphasis.color, for the words in emphasis of its source",
  verticalalign: "text.place",
  anchor: "text.place",
};

/** Under `text.` these are not what they are on their own. */
const IN_TEXT: Readonly<Record<string, string>> = {
  ...TEXTS,
  borderradius: "text.background.radius",
  cornerradius: "text.background.radius",
  fill: "text.color",
  colour: "text.color",
  position: "text.place, and transform.x and transform.y from there",
  x: "transform.x",
  y: "transform.y",
  width: "transform.width (where its lines break)",
  maxwidth: "transform.width (where its lines break)",
  scale: "transform.scale",
  opacity: "opacity",
  content: "the text itself is source.text of the clip",
  text: "the text itself is source.text of the clip",
  value: "the text itself is source.text of the clip",
};

const effect = (type: string) => `an effect does it (effect.add with type "${type}")`;
const SPEED = "the speed of a clip is no property: clip.setSpeed changes it";
const FADES =
  'enter and exit of the clip fade it in and out, such as {"type":"fade","duration":"0.5"}';

/** What is no property here, and what does it instead. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  speed: SPEED,
  playbackrate: SPEED,
  timeremap: SPEED,
  velocity: SPEED,
  blur: effect("blur"),
  gaussianblur: effect("blur"),
  filter: "effects do it: effect.add",
  crop: effect("crop"),
  clippath: effect("crop"),
  mask: `${effect("crop")}, or "round" for round corners`,
  borderradius: effect("round"),
  cornerradius: effect("round"),
  brightness: effect("brightness"),
  exposure: effect("brightness"),
  contrast: effect("contrast"),
  saturation: effect("saturation"),
  hue: effect("hue"),
  temperature: effect("temperature"),
  sharpen: effect("sharpen"),
  sharpness: effect("sharpen"),
  glow: effect("glow"),
  vignette: effect("vignette"),
  boxshadow: effect("shadow"),
  fadein: FADES,
  fadeout: FADES,
  zindex: "what is in front goes by the order of the tracks: track.move",
  visible: "hidden of the clip leaves it out: clip.update",
  visibility: "hidden of the clip leaves it out: clip.update",
  display: "hidden of the clip leaves it out: clip.update",
  muted: "muted of the track silences it: track.update",
};

const PATHS = Object.keys(BUILT_IN_PROPERTIES);

const own = (names: Readonly<Record<string, string>>, name: string): string | undefined =>
  Object.hasOwn(names, name) ? names[name] : undefined;

/**
 * What a property that is not there was meant to be, as the rest of a sentence about it: the one of
 * ours that other tools call so, or what does it when no property does, or the closest by letters.
 */
export function meantProperty(path: string): string | undefined {
  const [first = "", ...rest] = path.split(".");
  const inText = first.toLowerCase() === "text" && rest.length > 0;
  // What CSS and other tools group under: style.fontSize, transform.left, audio.gain.
  const name = plain(rest.length > 0 ? rest.join("") : first);
  const last = plain(rest.at(-1) ?? first);
  const lists = inText ? [IN_TEXT] : [PROPERTIES, TEXTS];
  // As it is, but for case and separators, before what other tools mean by it.
  const same = PATHS.find((known) => plain(known) === plain(path));
  if (same !== undefined) return `did you mean ${same}?`;
  for (const each of inText ? [name] : [plain(path), name, last]) {
    for (const list of lists) {
      const known = own(list, each);
      if (known !== undefined)
        return known.startsWith("the text") ? known : `did you mean ${known}?`;
    }
    const elsewhere = own(ELSEWHERE, each);
    if (elsewhere !== undefined) return elsewhere;
  }
  const close = didYouMean(path, PATHS);
  return close && `did you mean ${close}?`;
}

/** What operations are called elsewhere, and what they are here. */
const OPERATIONS: Readonly<Record<string, string>> = {
  "clip.edit": "clip.update",
  "clip.set": "clip.update",
  "clip.modify": "clip.update",
  "clip.cut": "clip.split",
  "clip.razor": "clip.split",
  "clip.speed": "clip.setSpeed",
  "clip.retime": "clip.setSpeed",
  "clip.resize": "clip.trim",
  "clip.replace": "source.replace",
  "clip.addeffect": "effect.add",
  "clip.duplicate": "clip.add",
  "clip.copy": "clip.add",
  "clip.fadein": "clip.setTransition",
  "clip.fadeout": "clip.setTransition",
  "clip.addtransition": "clip.setTransition",
  "transition.add": "join.add",
  "transition.set": "clip.setTransition",
  "transition.update": "join.update",
  "transition.remove": "join.remove",
  "crossfade.add": "join.add",
  "dissolve.add": "join.add",
  "title.add": "text.add",
  "text.update": "clip.update",
  "text.setstyle": "text.style",
  "subtitle.add": "caption.add",
  "subtitles.add": "caption.add",
  "subtitle.update": "caption.update",
  "subtitle.import": "caption.import",
  "caption.remove": "clip.remove",
  "caption.style": "text.style",
  "text.remove": "clip.remove",
  "keyframe.add": "property.edit",
  "keyframe.set": "property.edit",
  "keyframe.remove": "property.edit",
  "keyframes.set": "property.edit",
  "property.set": "property.edit",
  "property.update": "property.edit",
  "clip.animate": "property.edit",
  "filter.add": "effect.add",
  "chapter.add": "section.add",
  "layer.add": "track.add",
  "timeline.addtrack": "track.add",
  "track.rename": "track.update",
  "section.rename": "section.update",
  "scene.create": "scene.add",
};

/** Verbs that mean the same: `track.create` is `track.add`. */
const VERBS: Readonly<Record<string, string>> = {
  create: "add",
  insert: "add",
  new: "add",
  delete: "remove",
  edit: "update",
  modify: "update",
  change: "update",
  set: "update",
};

/** The operation that a name of another tool is, among those there are. */
export function meantOperation(op: string, names: readonly string[]): string | undefined {
  const lower = op.toLowerCase();
  const known = own(OPERATIONS, lower);
  if (known !== undefined) return known;
  const [group = "", verb = ""] = lower.split(".");
  const ours = own(VERBS, verb);
  const same = ours && names.find((name) => name.toLowerCase() === `${group}.${ours}`);
  return same || didYouMean(op, names);
}

/** What parameters are called elsewhere: each could be one of these, whichever fits there. */
const PARAMETERS: Readonly<Record<string, readonly string[]>> = {
  length: ["duration"],
  begin: ["start"],
  begintime: ["start"],
  time: ["at", "start"],
  position: ["at", "start", "index"],
  at: ["time", "start"],
  start: ["at", "time", "from"],
  from: ["start"],
  to: ["end"],
  type: ["kind"],
  kind: ["type"],
  layer: ["track"],
  props: ["properties"],
  style: ["properties"],
  keyframes: ["keys", "properties", "edits"],
  title: ["name", "text"],
  label: ["name"],
  content: ["text"],
  transitionin: ["enter"],
  transitionout: ["exit"],
  fadein: ["enter"],
  fadeout: ["exit"],
  in: ["enter", "start"],
  out: ["exit", "end"],
  easing: ["curve", "ease", "interp"],
  ease: ["curve", "interp"],
  rate: ["speed"],
  params: ["values"],
  parameters: ["values"],
  settings: ["values", "changes"],
  options: ["values"],
  update: ["changes"],
  updates: ["changes"],
  set: ["changes"],
  captions: ["items"],
  subtitles: ["items"],
  mute: ["muted"],
  replacement: ["with"],
  replace: ["with", "replaceWith"],
  property: ["path"],
  target: ["owner", "clip"],
  after: ["before"],
  oldstring: ["old_text"],
  oldstr: ["old_text"],
  search: ["old_text", "query", "find"],
  newstring: ["new_text"],
  newstr: ["new_text"],
  replaceall: ["replace_all"],
  file: ["path"],
  filepath: ["path"],
  filename: ["path"],
};

/** The parameter that a name is most likely meant for, among those that fit there. */
export function meantParameter(name: string, names: readonly string[]): string | undefined {
  // Two letters apart is close for long names and nothing at all for short ones: what other tools
  // call it comes first, but not before the same name in another case.
  const same = names.find((known) => plain(known) === plain(name));
  if (same !== undefined) return same;
  const other = Object.hasOwn(PARAMETERS, plain(name)) ? PARAMETERS[plain(name)] : undefined;
  return other?.find((known) => names.includes(known)) ?? didYouMean(name, names);
}

/** All that these names lead to, which a test holds against what there is. */
export const OTHER_NAMES = {
  properties: [PROPERTIES, TEXTS, IN_TEXT, ELSEWHERE].flatMap((each) => Object.values(each)),
  operations: Object.values(OPERATIONS),
} as const;
