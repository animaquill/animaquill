import {
  clipStart,
  entryOf,
  nameKeyOf,
  projectFrameRate,
  valueWithout,
  type ClipDescription,
  type ClipState,
  type ProjectState,
} from "@animaquill/core";
import {
  BUILT_IN_PROPERTIES,
  COLOR_PATTERN,
  ELEMENT_PROPERTIES,
  TIME_PATTERN,
  TRANSPARENT,
  builtInEffect,
  isAnimation,
  mediaOfTrack,
  parameterOf,
  parseTime,
  toSeconds,
  type ObjectDescriptor,
  type PropertySpec,
  type PropertyValue,
  type TransitionRef,
} from "@animaquill/schema";
import type { TFunction } from "i18next";
import { groupOf, nameOf, textOf } from "../properties/names.ts";
import { formatNumber } from "../properties/scrub.ts";
import { effectName } from "../resources/effects.ts";
import { formatTimecode, frameAt, frameRate, type FrameRate } from "../timeline/frames.ts";
import { formatPace } from "../timeline/speed.ts";
import { transitionName } from "../timeline/transition-names.ts";
import { changeName } from "./objectName.ts";
import type { TurnChange } from "./summary.ts";

/**
 * What the fields AI changed are called and what they hold, as people know them from the properties
 * and the timeline: "位置 X", "不透明度" 50%, a time as the ruler has it. The same for a value of the
 * project and for one the tools wrote down in short (`shortText` of `@animaquill/tools`), which is
 * all there is once the undo log went.
 */

/** Text from a project is text, whatever it looks like. */
const asText = { interpolation: { escapeValue: false } } as const;

/** What a clip offers, with what the code of its scene registered: only the editor knows that. */
export type Describe = (clip: ClipState) => ClipDescription | undefined;

/** What a field is of: an object of the project, as it is now. */
export interface About {
  readonly change: Pick<TurnChange, "kind" | "id" | "timeline">;
  readonly state: ProjectState | undefined;
  /** Without it, the properties of things in scenes go by the names they have in the code. */
  readonly describe?: Describe | undefined;
}

export interface ValueWords {
  readonly text: string;
  /** A color to show next to it. */
  readonly color?: string;
}

/** A value the tools wrote down as missing. */
export const isNone = (value: string | undefined): boolean =>
  value === undefined || value === "none";

const clipOf = (about: About | undefined) =>
  about?.change.kind === "clip"
    ? entryOf(entryOf(about.state?.timelines, about.change.timeline ?? "")?.clips, about.change.id)
    : undefined;

/** A marker has a time it is at; the one of a clip is how fast it goes. */
const isSpeed = (path: string, about: About | undefined) =>
  path === "time" && about?.change.kind === "clip";

/** How fast a clip goes: at its own speed where nothing says so. Undefined where that changes. */
export function speedWords(t: TFunction, value: unknown): string | undefined {
  const { speed, reverse } = (value ?? { speed: 1 }) as { speed?: unknown; reverse?: unknown };
  if (typeof speed !== "number") return undefined;
  return speed === 0 ? t("timeline.speed.frozen") : formatPace(speed, reverse === true);
}

/** What another speed changes of a clip along with it, which says nothing new. */
const WITH_SPEED: ReadonlySet<string> = new Set(["duration", "start", "offset"]);

/** The fields of a change as people know them: another speed is one thing, not all it comes to. */
export function fieldsToTell({ kind, fields }: TurnChange): TurnChange["fields"] {
  const time = kind === "clip" ? fields.find(({ path }) => path === "time") : undefined;
  if (!time) return fields;
  const paceOf = (text: string | undefined) => {
    const { speed, reverse } = (fromTold("time", text) ?? { speed: 1 }) as Record<string, unknown>;
    return typeof speed === "number" ? `${speed} ${reverse === true}` : undefined;
  };
  const [before, after] = [paceOf(time.before), paceOf(time.after)];
  if (before === undefined || after === undefined) return fields;
  // The same speed from another place of the media on, as cutting leaves it.
  if (before === after) return fields.filter((field) => field !== time);
  return [time, ...fields.filter((field) => field !== time && !WITH_SPEED.has(field.path))];
}

/** The type of an effect of the clip, by its id: the id itself where the effect is gone. */
const effectTypeOf = (about: About | undefined, id: string) =>
  entryOf(clipOf(about)?.effects, id)?.type ?? id;

/** The scene parameter a property sets, as the scene calls it. */
function paramOf(about: About | undefined, id: string) {
  const source = clipOf(about)?.source as { scene?: string; sound?: string } | undefined;
  const manifest =
    source?.scene !== undefined
      ? entryOf(about?.state?.scenes, source.scene)
      : source?.sound !== undefined
        ? entryOf(about?.state?.sounds, source.sound)
        : undefined;
  return manifest?.params?.find((param) => param.id === id);
}

const OBJECT = "object.";

/** What the scene of a clip registered that has a property, by its path without `properties.`. */
export function registeredOf(
  property: string,
  about: About | undefined,
): { readonly object: ObjectDescriptor; readonly spec: PropertySpec } | undefined {
  if (!property.startsWith(OBJECT)) return undefined;
  const clip = clipOf(about);
  for (const object of (clip && about?.describe?.(clip)?.objects) ?? []) {
    const spec = object.properties.find(({ path }) => path === property);
    if (spec) return { object, spec };
  }
  return undefined;
}

/** What something in a scene is called: as its code says, or else its id there. */
export const objectNameOf = ({ name, id }: ObjectDescriptor): string =>
  name ?? (id.startsWith(OBJECT) ? id.slice(OBJECT.length) : id);

/** The thing in a scene a field is of, by the name that `fieldName` says with it. */
export function thingOf(path: string, about: About | undefined): string | undefined {
  const [top, ...rest] = path.split(".");
  const registered = top === "properties" ? registeredOf(rest.join("."), about) : undefined;
  return registered && objectNameOf(registered.object);
}

/** What is known of a property of a clip or a track, by its path without `properties.`. */
function specOf(property: string, about: About | undefined): PropertySpec | undefined {
  if (Object.hasOwn(BUILT_IN_PROPERTIES, property)) return BUILT_IN_PROPERTIES[property];
  const [head, id = "", ...rest] = property.split(".");
  const inner = rest.join(".");
  if (head === "element") {
    return [...ELEMENT_PROPERTIES.html, ...ELEMENT_PROPERTIES.svg].find(
      ({ path }) => path === inner,
    );
  }
  if (head === "effect") {
    const effect = builtInEffect(effectTypeOf(about, id));
    return effect && parameterOf(effect, inner);
  }
  return registeredOf(property, about)?.spec;
}

/**
 * What a property nobody set comes to, which is what the picture shows: a caption goes by the look of
 * its track, and all else by the default.
 */
export function unsetValue(
  property: string,
  about: About | undefined,
  spec = specOf(property, about),
): unknown {
  if (!spec) return undefined;
  const clip = clipOf(about);
  const timeline = about?.change.timeline;
  if (clip?.source.kind !== "text" || !about?.state || timeline === undefined) return spec.default;
  const track = entryOf(entryOf(about.state.timelines, timeline)?.tracks, clip.track);
  const at = toSeconds(clipStart(clip));
  return valueWithout(about.state, clip, spec, at, undefined, track) ?? spec.default;
}

/**
 * What a field of an object is called. The X of a position says so, since a clip has two of them,
 * what an effect takes goes with the name of the effect, and what something in a scene has with the
 * name of that: "“她”的大小".
 */
export function fieldName(t: TFunction, path: string, about?: About): string {
  if (isSpeed(path, about)) return t("chat.fields.speed");
  if (path.startsWith("properties.")) {
    const property = path.slice("properties.".length);
    const [head, id = ""] = property.split(".");
    if (head === "param") return paramOf(about, id)?.name ?? id;
    const registered = registeredOf(property, about);
    if (registered) {
      const { object, spec } = registered;
      const inner = property.split(".").at(-1) ?? property;
      const name = [spec.group && groupOf(t, spec.group), spec.name ?? inner];
      return t("chat.fields.inScene", {
        object: objectNameOf(object),
        name: name.filter(Boolean).join(" "),
        ...asText,
      });
    }
    const spec = specOf(property, about);
    const name = spec
      ? nameOf(t, { ...spec, path: property })
      : textOf(t, `property.name.${nameKeyOf(property)}`, property.split(".").at(-1) ?? property);
    return [
      head === "effect" && effectName(t, effectTypeOf(about, id)),
      head === "element" && id,
      spec?.group && groupOf(t, spec.group),
      name,
    ]
      .filter(Boolean)
      .join(" ");
  }
  const [top = path, id, ...rest] = path.split(".");
  if (top === "effects" && id !== undefined) {
    const effect = `${t("chat.fields.effects")} ${effectName(t, effectTypeOf(about, id))}`;
    const [field] = rest;
    return field === undefined || field === "type"
      ? effect
      : `${effect} ${t(`chat.fields.${field}`, { defaultValue: t("chat.fields.other") })}`;
  }
  const name = t(`chat.fields.${top}`, { defaultValue: t("chat.fields.other") });
  const inner = [id, ...rest].filter(Boolean).at(-1);
  // What a clip shows: its color, its scene and so on say enough by themselves.
  if (top === "source" && inner !== undefined) {
    return t(`chat.fields.${inner}`, { defaultValue: name });
  }
  // Of a transition or the like, which of what it says: "入场转场 时长".
  return inner === undefined || inner === "type"
    ? name
    : `${name} ${t(`chat.fields.${inner}`, { defaultValue: "" })}`.trim();
}

/** Fields that hold a time: where a clip starts, how long it or a transition takes. */
export const isTimeField = (path: string) =>
  !path.startsWith("properties.") && /(^|\.)(start|end|time|duration|offset)$/.test(path);

/** What a value the tools wrote down in short was, as far as that says it. */
export function fromTold(path: string, text: string | undefined): unknown {
  if (text === undefined || text === "none") return undefined;
  const keys = /^animated \((\d+) keys/.exec(text);
  if (keys) return { keys: Array.from({ length: Number(keys[1]) }) };
  if (/^(enter|exit)$/.test(path)) {
    const [, type, duration] = /^(.+)\((.*)\)$/.exec(text) ?? [];
    return type === undefined ? undefined : { type, duration };
  }
  if (!path.startsWith("properties.") && /^(true|false)$/.test(text)) return text === "true";
  if (/^[[{"]/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      // Cut short: what it is of is in there all the same.
      const [, speed] = (path === "time" && /^\{"speed":(\d+(?:\.\d+)?)/.exec(text)) || [];
      if (speed !== undefined)
        return { speed: Number(speed), reverse: text.includes('"reverse":true') };
      const [, kind, id] = /"(asset|scene|sound|color|type)":"([^"]+)"/.exec(text) ?? [];
      return kind === undefined ? undefined : { [kind]: id };
    }
  }
  if (path.startsWith("properties.")) {
    if (/^(true|false)$/.test(text)) return text === "true";
    if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(text)) return Number(text);
  }
  return text;
}

/** How times of the project read, as on the ruler. */
export const rateOf = (state: ProjectState | undefined): FrameRate =>
  frameRate(state ? projectFrameRate(state.manifest) : "30");

/** As long as a value of something else gets in one line. */
const MOST_CHARACTERS = 60;
const short = (text: string) => {
  const letters = [...text];
  return letters.length > MOST_CHARACTERS
    ? `${letters.slice(0, MOST_CHARACTERS - 1).join("")}…`
    : text;
};

const plainNumber = (value: number) => String(Math.round(value * 100) / 100);

/** Where a track or a section is among the others, as the tools say it (`positionText`). */
function positionWords(t: TFunction, text: string, about: About | undefined): string | undefined {
  const { timeline } = about?.change ?? {};
  if (text === "in front of all") return t("chat.card.position.top");
  if (text === "last") return t("chat.card.position.last");
  const [, where, id = ""] = /^(behind|before) (.+)$/.exec(text) ?? [];
  if (where === undefined) return undefined;
  const kind = where === "behind" ? "track" : "section";
  const name =
    changeName(t, { kind, id, ...(timeline !== undefined && { timeline }) }, about?.state) ?? "";
  return t(`chat.card.position.${where as "behind" | "before"}`, { name, ...asText });
}

/** What something names of the project: the asset a clip shows, the scene, or its color. */
function sourceWords(
  t: TFunction,
  source: Record<string, unknown>,
  state: ProjectState | undefined,
): ValueWords | undefined {
  if (typeof source.color === "string") return { text: source.color, color: source.color };
  const media = source.media as { asset?: unknown } | undefined;
  for (const [kind, id] of [
    ["asset", source.asset ?? media?.asset],
    ["scene", source.scene],
    ["sound", source.sound],
  ] as const) {
    if (typeof id !== "string") continue;
    const name = changeName(t, { kind, id }, state);
    return name === undefined ? undefined : { text: name };
  }
  return undefined;
}

/**
 * A value as the editor shows it elsewhere. Undefined where there is none to tell in one line, as
 * for a list of formats: then only that it changed is said.
 */
export function valueWords(
  t: TFunction,
  path: string,
  value: unknown,
  about: About,
): ValueWords | undefined {
  const { state } = about;
  if (isSpeed(path, about)) {
    const text = speedWords(t, value);
    return text === undefined ? undefined : { text };
  }
  const property = path.startsWith("properties.") ? path.slice("properties.".length) : undefined;
  const spec = property === undefined ? undefined : specOf(property, about);
  // A property nobody set has a value all the same, which is what the picture shows.
  const given =
    property !== undefined && (value === undefined || value === null)
      ? unsetValue(property, about, spec)
      : (value ?? undefined);
  if (given === undefined) return undefined;
  if (property !== undefined && isAnimation(given as PropertyValue)) {
    const { keys } = given as { keys: readonly unknown[] };
    return { text: t("chat.card.keys", { count: keys.length }) };
  }
  if (typeof given === "boolean") {
    return { text: t(given ? "chat.beforeAfter.on" : "chat.beforeAfter.off") };
  }
  if (typeof given === "number") {
    return { text: spec ? formatNumber(given, spec) : plainNumber(given) };
  }
  if (typeof given === "string") {
    if (path === "position") {
      const text = positionWords(t, given, about);
      return text === undefined ? undefined : { text };
    }
    if (isTimeField(path)) {
      if (!TIME_PATTERN.test(given)) return { text: given };
      const rate = rateOf(state);
      return { text: formatTimecode(frameAt(toSeconds(parseTime(given)), rate), rate) };
    }
    if (given === TRANSPARENT) return { text: t("color.none"), color: given };
    if (COLOR_PATTERN.test(given)) return { text: given, color: given };
    if (property !== undefined && spec?.type === "choice") {
      return { text: textOf(t, `property.choice.${nameKeyOf(property)}.${given}`, given) };
    }
    if (path === "status" && about.change.kind === "note") {
      return { text: t(`chat.noteStatus.${given}`, { defaultValue: given }) };
    }
    if (path === "track") {
      const { timeline } = about.change;
      const track = { kind: "track", id: given, ...(timeline !== undefined && { timeline }) };
      const name = changeName(t, track as TurnChange, state);
      return name === undefined ? undefined : { text: name };
    }
    if (/^effects\.[^.]+\.type$/.test(path)) return { text: effectName(t, given) };
    // An inner id says nothing to people.
    if (path === "link" || path === "id" || path === "from" || path === "to") return undefined;
    return { text: short(given) };
  }
  if (Array.isArray(given)) {
    return given.every((item) => typeof item === "number")
      ? { text: given.map(plainNumber).join(", ") }
      : undefined;
  }
  const record = given as Record<string, unknown>;
  if (path === "source") return sourceWords(t, record, state);
  if ((path === "enter" || path === "exit") && typeof record.type === "string") {
    const clip = clipOf(about);
    const timeline = entryOf(state?.timelines, about.change.timeline ?? "");
    const track = clip && entryOf(timeline?.tracks, clip.track);
    const media = mediaOfTrack(track?.kind ?? "video");
    return { text: transitionName(t, record as unknown as TransitionRef, path, media) };
  }
  return undefined;
}

/** A value the tools wrote down in short, in the words of the editor. */
export const toldWords = (
  t: TFunction,
  path: string,
  text: string | undefined,
  about: About,
): ValueWords | undefined => valueWords(t, path, fromTold(path, text), about);
