import {
  clipOffset,
  clipStart,
  describeClip,
  entryOf,
  isNotePlace,
  objectOfPath,
  projectFrameRate,
  type Clash,
  type MergeConflict,
  type ProjectState,
  type ProjectStore,
  type SceneRegistry,
} from "@animaquill/core";
import {
  BUILT_IN_PROPERTIES,
  add,
  parseTime,
  subtract,
  type PropertySpec,
  toSeconds,
} from "@animaquill/schema";
import type { TFunction } from "i18next";
import { changeName } from "../chat/objectName.ts";
import { timeText } from "../chat/toolSummary.ts";
import { formatTimecode, frameAt, frameRate } from "../timeline/frames.ts";
import { formatNumber } from "../properties/scrub.ts";
import { fieldName, speedWords } from "../chat/change-value.ts";

/**
 * The places that people changed in the editor while something else changed them in the folder, such
 * as an AI tool that writes the files: what each is called, what both sides have, and going from one
 * to the other. No DOM.
 */

/** Text from a project is text, whatever it looks like. */
const asText = { interpolation: { escapeValue: false } } as const;

/** Kinds whose other side `conflict.take` takes, see `ConflictKind` of @animaquill/core. */
const TAKEABLE: ReadonlySet<string> = new Set(["value", "parts", "lines", "file", "order"]);

type Named = Parameters<typeof changeName>[1];

export const isTakeable = ({ kind }: MergeConflict): boolean => TAKEABLE.has(kind);

export type Which = "ours" | "theirs";

/** One thing both sides changed. Only a value with parts has more than one of a conflict. */
export interface Detail {
  /** Which part it is, such as the keyframe of a moment. Undefined where it is all of it. */
  readonly label?: string;
  readonly ours: string;
  readonly theirs: string;
}

export interface BothChanged {
  readonly name: string;
  readonly details: readonly Detail[];
  /** How many more there are than `details` has. */
  readonly more: number;
  /** Lines of code, to be shown as such. */
  readonly isCode: boolean;
}

/** More than this says less. */
const MOST_DETAILS = 5;
const MOST_TEXT = 80;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const cut = (text: string) => (text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT - 1)}…` : text);

/** Fields that hold a time, which reads as one. */
const TIMES: ReadonlySet<string> = new Set([
  "start",
  "duration",
  "offset",
  "sourceEnd",
  "end",
  "time",
]);

/** The path of the property a conflict is about, if it is one. */
const propertyOf = (path: readonly string[]) => {
  const at = path.indexOf("properties");
  return at < 0 ? undefined : path[at + 1];
};

/** The clip a path goes through, if it does. */
function clipOf(state: ProjectState, [top, timeline = "", level, id = ""]: readonly string[]) {
  if (top !== "timelines" || level !== "clips") return undefined;
  return entryOf(entryOf(state.timelines, timeline)?.clips, id);
}

/** The project a conflict is in, and what is known of the code of its scenes. */
interface Place {
  readonly state: ProjectState;
  readonly registry: SceneRegistry | undefined;
}

/** What describes a property, such as one of a scene, which has a name and a unit of its own. */
function specOf(
  { state, registry }: Place,
  path: readonly string[],
  property: string,
): PropertySpec | undefined {
  const clip = clipOf(state, path);
  const described = clip
    ? describeClip(state, clip, registry).objects.flatMap(({ properties }) => properties)
    : [];
  return described.find((spec) => spec.path === property) ?? BUILT_IN_PROPERTIES[property];
}

/** What a property is called, as everywhere: "位置 X", "“她”的大小". */
const propertyName = (
  t: TFunction,
  { state, registry }: Place,
  path: readonly string[],
  property: string,
): string =>
  fieldName(t, `properties.${property}`, {
    change: objectOfPath(path),
    state,
    describe: (clip) => describeClip(state, clip, registry),
  });

/** One step of a path: a field by what people call it, a thing in a list by its id. */
const wordOf = (t: TFunction, step: string): string =>
  t(`folder.both.field.${step}`, {
    defaultValue: t(`chat.fields.${step}`, { defaultValue: step }),
  });

/** What a value is of: a property, or a field by its name. */
type About = PropertySpec | string | undefined;

/** Whether a place is the `time` of a clip, which is how fast it goes. */
const isClipSpeed = (path: readonly string[]) =>
  objectOfPath(path).kind === "clip" && path.at(-1) === "time";

function valueText(t: TFunction, value: unknown, about: About): string {
  if (value === undefined) return t("folder.both.none");
  if (typeof value === "number") {
    return typeof about === "object" ? formatNumber(value, about) : plain(value);
  }
  if (typeof value === "boolean") return value ? "✓" : "✗";
  if (typeof value === "string") {
    return typeof about === "string" && TIMES.has(about) ? (timeText(value) ?? value) : cut(value);
  }
  if (isRecord(value)) {
    if (Array.isArray(value["keys"]))
      return t("folder.both.keys", { count: (value["keys"] as unknown[]).length });
    // A keyframe, a named thing, a transition: by what people know it by.
    if ("time" in value && "value" in value) return valueText(t, value["value"], about);
    if (typeof value["name"] === "string") return cut(value["name"]);
    if (typeof value["duration"] === "string") return timeText(value["duration"]) ?? "";
  }
  if (Array.isArray(value)) {
    return cut(
      value
        .map((item) => (isRecord(item) ? String(item["name"] ?? item["id"] ?? "") : String(item)))
        .join("、"),
    );
  }
  return cut(JSON.stringify(value));
}

/** A moment as people see it everywhere else: on the timeline, to the frame. */
function momentText(state: ProjectState, path: readonly string[], time: string): string {
  const clip = clipOf(state, path);
  const at = clip
    ? add(clipStart(clip), subtract(parseTime(time), clipOffset(clip)))
    : parseTime(time);
  const rate = frameRate(projectFrameRate(state.manifest));
  return formatTimecode(frameAt(toSeconds(at), rate), rate);
}

/** Where a note is: when, as people see it on the timeline, and on which clip. */
function notePlaceText(t: TFunction, state: ProjectState, value: unknown): string {
  if (!isRecord(value)) return t("folder.both.none");
  const { timeline, time, end, targets } = value;
  const [first] = Array.isArray(targets) ? targets : [];
  const id = isRecord(first) && typeof first["clip"] === "string" ? first["clip"] : undefined;
  const path = ["timelines", String(timeline), "clips", id ?? ""];
  const when = [time, end]
    .filter((each) => typeof each === "string")
    .map((each) => momentText(state, path, each))
    .join(" – ");
  if (id === undefined) return when;
  const name =
    changeName(t, { kind: "clip", id, timeline: String(timeline) } as Named, state) ?? id;
  return t("folder.both.object", { kind: when, name, ...asText });
}

/** How a key goes on, with the numbers people can set where it has some. */
function curveText(t: TFunction, value: unknown): string {
  const { interp, out, preset, spring } = isRecord(value) ? value : {};
  const numbers = (all: readonly unknown[]) => all.map((each) => plain(Number(each))).join("、");
  switch (interp) {
    case "hold":
      return t("keyframes.ease.hold");
    case "spring":
      return `${t("keyframes.ease.spring")} ${numbers(isRecord(spring) ? Object.values(spring) : [])}`;
    case "bezier":
      return `${t("folder.both.curve")} ${numbers(Array.isArray(out) ? out : [])}`;
    case "preset": {
      const name = String(preset);
      const known = PRESETS.find((each) => name.startsWith(each));
      return known ? t(`keyframes.ease.${known}`) : name;
    }
    default:
      return t("keyframes.ease.linear");
  }
}
const PRESETS = ["overshoot", "elastic", "bounce", "steps"] as const;

const plain = (value: number) => String(Number(value.toFixed(3)));

function extendText(t: TFunction, value: unknown): string {
  return value === "loop" || value === "pingpong" || value === "continue"
    ? t(`keyframes.extend.${value}`)
    : t("keyframes.extend.hold");
}

function noiseText(t: TFunction, value: unknown): string {
  const [noise] = Array.isArray(value) ? value : [];
  if (!isRecord(noise)) return t("folder.both.none");
  return (["amount", "frequency"] as const)
    .map((each) => `${t(`keyframes.noise.${each}`)} ${plain(Number(noise[each]))}`)
    .join("、");
}

function detailOf(t: TFunction, place: Place, path: readonly string[], clash: Clash): Detail {
  const { state } = place;
  const { at, what, time } = clash;
  const property = propertyOf([...path, ...at]);
  const about = property === undefined ? (at.at(-1) ?? path.at(-1)) : specOf(place, path, property);
  const sides = (say: (value: unknown) => string) => ({
    ours: say(clash.ours),
    theirs: say(clash.theirs),
  });
  const moment = time === undefined ? undefined : momentText(state, path, time);
  if (moment !== undefined) {
    const label = t("folder.both.key", { time: moment });
    if (what === "time") {
      const when = (value: unknown) =>
        t("folder.both.at", { time: momentText(state, path, String(value)) });
      return { label, ...sides(when) };
    }
    if (what === "curve") {
      const curve = (value: unknown) => curveText(t, value);
      return { label, ...sides(curve) };
    }
    // A key that is somewhere else on a side: where it went goes with what it holds there.
    const withPlace = (value: unknown) => {
      const text = valueText(t, value, about);
      const went = what === "key" && isRecord(value) ? value["time"] : undefined;
      return typeof went === "string" && went !== time
        ? t("folder.both.moved", { time: momentText(state, path, went), value: text, ...asText })
        : text;
    };
    return { label, ...sides(withPlace) };
  }
  if (what === "extend") {
    const part = at.at(-1);
    if (part === "before" || part === "after") {
      return { label: t(`keyframes.extend.${part}`), ...sides((value) => extendText(t, value)) };
    }
    return { label: t("keyframes.noise.title"), ...sides((value) => noiseText(t, value)) };
  }
  if (what === "order")
    return { label: t("folder.both.order"), ...sides((value) => valueText(t, value, undefined)) };
  // The field, and what of it where that is a thing in a list, such as a format.
  const label = at.map((each) => wordOf(t, each)).join(" ");
  return { ...(label !== "" && { label }), ...sides((value) => valueText(t, value, about)) };
}

/** How deep the object of a kind is in the project: what comes after is of it. */
const DEPTHS: Readonly<Partial<Record<string, number>>> = {
  project: 1,
  timeline: 2,
  scene: 2,
  sound: 2,
  asset: 2,
};

/** What people call the place: 片段「标题」的位置 X. */
function placeOf(t: TFunction, place: Place, conflict: MergeConflict): string {
  const { state } = place;
  const { path, kind, file, lines } = conflict;
  if (kind === "file") return file;
  if (kind === "lines") {
    return lines && lines.to > lines.from ? `${file}:${lines.from + 1}` : file;
  }
  if (kind === "order")
    return t(`folder.both.wholeOrder.${path[2] === "tracks" ? "tracks" : "sections"}`);
  const object = objectOfPath(path);
  const property = propertyOf(path);
  // What a version changes of a clip is deeper down.
  const field = path[path[2] === "overrides" ? 6 : (DEPTHS[object.kind] ?? 4)];
  const part =
    property !== undefined
      ? propertyName(t, place, path, property)
      : field === undefined
        ? undefined
        : isClipSpeed(path)
          ? t("chat.fields.speed")
          : wordOf(t, field);
  const whole = t(`chat.kinds.${object.kind}`);
  if (object.kind === "project") return part ?? whole;
  const name = changeName(t, object as Named, state);
  const said =
    name === undefined ? whole : t("folder.both.object", { kind: whole, name, ...asText });
  return part === undefined ? said : t("folder.both.of", { object: said, part, ...asText });
}

/**
 * What a conflict is about and what both sides have, in words. What scenes registered names the
 * people and things in them.
 */
export function describeBoth(
  t: TFunction,
  state: ProjectState,
  conflict: MergeConflict,
  registry?: SceneRegistry,
): BothChanged {
  const { path, kind, clashes } = conflict;
  const place: Place = { state, registry };
  const name = placeOf(t, place, conflict);
  const isCode = kind === "lines";
  if (kind === "parts" && clashes && clashes.length > 0) {
    const details = clashes.slice(0, MOST_DETAILS).map((each) => detailOf(t, place, path, each));
    return { name, details, more: clashes.length - details.length, isCode };
  }
  const say = (value: unknown): string => {
    if (isNotePlace(path)) return notePlaceText(t, state, value);
    if (kind === "file") return value === undefined ? t("folder.both.none") : conflict.file;
    if (isCode) return typeof value === "string" ? value.replace(/\n$/, "") : "";
    if (kind === "order" && Array.isArray(value)) {
      const thing = path[2] === "tracks" ? "track" : "section";
      const names = value.map(
        (id: string) => changeName(t, { kind: thing, id, timeline: path[1] } as Named, state) ?? id,
      );
      return names.join(" → ");
    }
    if (isClipSpeed(path)) return speedWords(t, value) ?? "";
    const property = propertyOf(path);
    return valueText(
      t,
      value,
      property === undefined ? path.at(-1) : specOf(place, path, property),
    );
  };
  return {
    name,
    details: [{ ours: say(conflict.ours), theirs: say(conflict.theirs) }],
    more: 0,
    isCode,
  };
}

/** What `conflict.take` is given to put one side in the place of the other. */
function takeCall(conflict: MergeConflict, to: Which) {
  const { file, path, kind, lines, around, ours, theirs } = conflict;
  const [now, next] = to === "theirs" ? [ours, theirs] : [theirs, ours];
  return {
    type: "conflict.take",
    params: {
      conflict: {
        file,
        path: [...path],
        kind,
        ...(lines && { lines }),
        ...(around && { around }),
        ...(now !== undefined && { ours: now }),
        ...(next !== undefined && { theirs: next }),
      },
    },
  };
}

/** Which side the project has there now, undefined once it is something else. */
export function sideOf(store: ProjectStore, conflict: MergeConflict): Which | undefined {
  const taken = store.execute(takeCall(conflict, "theirs"), { dryRun: true });
  if (taken.ok) return taken.patches.length > 0 ? "ours" : "theirs";
  return undefined;
}

/** Puts one side there, as an edit of people's own that undo takes back. */
export const takeSide = (store: ProjectStore, conflict: MergeConflict, to: Which) =>
  store.execute(takeCall(conflict, to));
