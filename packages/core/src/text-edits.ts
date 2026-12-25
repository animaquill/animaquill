import {
  BUILT_IN_PROPERTIES,
  Clip,
  Duration,
  Id,
  TEXT_PLACES,
  TEXT_STYLE,
  Time,
  Transition,
  add,
  canHold,
  compare,
  findTransition,
  formatTime,
  isSupported,
  newId,
  parseTime,
  toSeconds,
  type Properties,
  type PropertyValue,
} from "@animaquill/schema";
import { z } from "zod";
import {
  assertFree,
  clipPath,
  extendToFit,
  fitTransitions,
  spanOf,
  timelineOf,
  type Span,
} from "./clip-edits.ts";
import type { Draft } from "./draft.ts";
import { fail } from "./failures.ts";
import { checkValues } from "./join-edits.ts";
import {
  clipStateOf,
  entryOf,
  orderedTracks,
  type ClipState,
  type ProjectState,
  type TimelineState,
} from "./model.ts";
import { deepEqual } from "./patch.ts";
import { firstValue } from "./render-plan.ts";
import { fontFamilyOf, fontNames } from "./text/families.ts";
import { FONT_PROPERTIES, usesOfFont } from "./text/fonts.ts";
import { inherited, styledBy } from "./text/inherit.ts";
import { wordsLikeOthers } from "./text/moments.ts";
import { textValue } from "./text/style.ts";
import {
  TEXT_STYLES,
  TEXT_STYLE_NAMES,
  textMotionFor,
  textStyleOf,
  type TextStyle,
  type TextStyleName,
} from "./text/styles.ts";
import { atItsSpeed } from "./transition-speed.ts";

/*
 * Texts, for people and AI alike: one that is new, how texts look, and what draws them when a font
 * goes. Everything else about a text is what clips have.
 */

/** How long a text stays when nobody says so, in seconds. */
export const TEXT_LENGTH = "4";

/** A transition, or only its type: then it is as long as the text needs. */
const Motion = z.union([z.string().min(1), Transition]);

export const TextAdd = z.strictObject({
  timeline: Id,
  id: Id.optional(),
  text: z.string(),
  start: Time,
  duration: Duration.optional(),
  /** Without it, the front track of texts where that is free, or a new one in front of all. */
  track: Id.optional(),
  style: z.string().optional(),
  place: z.enum(TEXT_PLACES).optional(),
  enter: Motion.optional(),
  exit: Motion.optional(),
  emphasis: z.array(z.string().min(1)).optional(),
  second: z.string().optional(),
  properties: Clip.shape.properties,
});

export type TextAddParams = z.input<typeof TextAdd>;

export const TextAdded = z.strictObject({ id: Id, track: Id });

const ONE_OF = (rule: string) => ({ message: rule });

export const TextRestyle = z
  .strictObject({
    timeline: Id,
    clips: z.array(Id).min(1).optional(),
    /** A track of captions: all that say nothing else themselves. */
    track: Id.optional(),
    style: z.string().optional(),
    /** Another text, whose look they get. */
    from: Id.optional(),
  })
  .refine(
    ({ clips, track }) => (clips === undefined) !== (track === undefined),
    ONE_OF("clips 和 track 写其中一个"),
  )
  .refine(
    ({ style, from }) => (style === undefined) !== (from === undefined),
    ONE_OF("style 和 from 写其中一个"),
  );

export const TextRestyled = z.strictObject({ changed: z.array(Id).readonly() });

function styleNamed(name: string): TextStyleName {
  const known = TEXT_STYLE_NAMES.find((one) => one === name);
  return known ?? fail("unknown-text-style", { style: name, known: TEXT_STYLE_NAMES });
}

const FONTS: ReadonlySet<string> = new Set(FONT_PROPERTIES);

/** The names of fonts to write, each font once. */
const fontChoices = (state: Pick<ProjectState, "assets">): readonly string[] => [
  ...new Set([...fontNames(state)].map(([, { family }]) => family)),
];

/**
 * Checks a font that somebody asks for by name. What is there already and what files say goes
 * without: that is drawn with the default font, and is a problem.
 */
export function checkFont(
  state: Pick<ProjectState, "assets">,
  path: string,
  value: PropertyValue | undefined,
): void {
  if (typeof value !== "string" || !FONTS.has(path)) return;
  if (!fontFamilyOf(state, value)) fail("unknown-font", { font: value, known: fontChoices(state) });
}

/** Whether a track of pictures is for texts: with nothing else on it, and one of them, or empty. */
function holdsOnlyText(timeline: TimelineState, track: string): boolean {
  return Object.values(timeline.clips).every(
    (clip) => clip.track !== track || clip.source.kind === "text",
  );
}

/**
 * The track for a new text, or undefined for a new one in front: the front track of pictures, where
 * it only has texts and nothing at that time. Anywhere further back something could hide the text,
 * and among pictures it would be in the way of cutting them. `isShut` says which to leave alone.
 */
export function trackForText(
  timeline: TimelineState,
  span: Span,
  isShut: (track: string) => boolean = () => false,
): string | undefined {
  const front = orderedTracks(timeline).findLast(({ kind }) => kind === "video");
  if (!front || isShut(front.id) || !holdsOnlyText(timeline, front.id)) return undefined;
  const taken = Object.values(timeline.clips).some((clip) => {
    if (clip.track !== front.id) return false;
    const { from, to } = spanOf(clip);
    return compare(from, span.to) < 0 && compare(span.from, to) < 0;
  });
  return taken ? undefined : front.id;
}

/** The order of a new track of pictures in front of all others. */
function orderInFront(timeline: TimelineState): number {
  const tracks = orderedTracks(timeline);
  const last = tracks.findLastIndex(({ kind }) => kind === "video");
  const before = last < 0 ? tracks.at(-1)?.order : tracks[last]?.order;
  const after = last < 0 ? undefined : tracks[last + 1]?.order;
  if (before === undefined) return 0;
  return after === undefined ? before + 1 : (before + after) / 2;
}

/** How a text comes or goes, checked: with only a type, as long as the text needs. */
function motionOf(
  given: z.output<typeof Motion>,
  edge: "enter" | "exit",
  text: string,
): z.output<typeof Transition> {
  const transition = typeof given === "string" ? textMotionFor(given, text) : given;
  const found = findTransition(transition, "picture", edge, "text");
  if (found.kind === "missing") return fail("transition-missing", { why: found.why });
  if (!isSupported(found, "picture", edge, "text")) {
    return fail("transition-unsupported", { type: found.type, media: "picture", use: edge });
  }
  checkValues(found.spec, found.type, transition.values);
  return atItsSpeed(transition, "picture", edge);
}

/**
 * What a new text has from a style: how it looks, its place, and how it comes in. For whoever puts
 * one somewhere in another way than `text.add`, as by a drag onto the timeline.
 */
export function styledText(
  state: ProjectState,
  style: TextStyleName | undefined,
  text: string,
): { readonly properties?: Properties; readonly enter?: z.output<typeof Transition> } {
  if (style === undefined) return {};
  const { enter }: TextStyle = TEXT_STYLES[style];
  return {
    properties: textStyleOf(state, style),
    ...(enter !== undefined && { enter: motionOf(enter, "enter", text) }),
  };
}

/** Puts a text on a timeline: with a look, a place and a way to come and go, as one step. */
export function addText(
  draft: Draft,
  params: z.output<typeof TextAdd>,
  checks: {
    readonly idIsFree: (timeline: TimelineState, id: string) => void;
    readonly value: (path: string, value: PropertyValue) => void;
  },
): z.output<typeof TextAdded> {
  const { timeline, text, start, duration = TEXT_LENGTH, place, second, emphasis } = params;
  const target = timelineOf(draft, timeline);
  const id = params.id ?? newId("clip");
  checks.idIsFree(target, id);
  const name = params.style === undefined ? undefined : styleNamed(params.style);
  for (const [path, value] of Object.entries(params.properties ?? {})) {
    checks.value(path, value);
    checkFont(draft.state, path, value);
  }
  const from = parseTime(start);
  const span = { from, to: add(from, parseTime(duration)) };
  let track = params.track;
  if (track === undefined) {
    track = trackForText(target, span);
    if (track === undefined) {
      track = newId("track");
      const order = orderInFront(target);
      draft.set(["timelines", timeline, "tracks", track], { id: track, kind: "video", order });
    }
  } else {
    const home = entryOf(target.tracks, track) ?? fail("not-found", { kind: "track", id: track });
    if (!canHold(home.kind, "text")) {
      fail("wrong-track", { trackKind: home.kind, holds: "clip", sourceKind: "text" });
    }
    assertFree(target, track, [span], new Set());
  }
  const styled = styledText(draft.state, name, text);
  const properties = {
    ...styled.properties,
    ...(place && { "text.place": place }),
    ...params.properties,
  };
  const enter = params.enter === undefined ? styled.enter : motionOf(params.enter, "enter", text);
  const isCaption = entryOf(target.tracks, track)?.kind === "caption";
  const others = Object.values(target.clips).filter((other) => other.track === track);
  const words = isCaption
    ? wordsLikeOthers(others)(text, toSeconds(parseTime(duration)))
    : undefined;
  const clip = clipStateOf(
    {
      id,
      start: formatTime(from),
      duration,
      source: {
        kind: "text",
        text,
        ...(second && { second }),
        ...(emphasis && emphasis.length > 0 && { emphasis }),
        ...(words && { words }),
      },
      ...(Object.keys(properties).length > 0 && { properties }),
      ...(enter && { enter }),
      ...(params.exit !== undefined && { exit: motionOf(params.exit, "exit", text) }),
    },
    track,
  );
  draft.set(clipPath(timeline, id), clip);
  fitTransitions(draft, timeline, clip, parseTime(duration), "end");
  extendToFit(draft, timeline, span.to);
  return { id, track };
}

/** What a look is made of: how a text looks, not where it is, nor how it comes and goes. */
const LOOK_PATHS: readonly string[] = TEXT_STYLE.properties.flatMap(({ path }) =>
  ["text.place", "text.enter", "text.exit"].includes(path) ? [] : [path],
);

/**
 * What a style has a say in. How words stand out as they are said is not in there: people set that
 * up once, and it stays while they try on one style after another.
 */
const STYLE_PATHS = LOOK_PATHS.filter((path) => BUILT_IN_PROPERTIES[path]?.group !== "spoken");

const onlyLook = (properties: Properties): Properties =>
  Object.fromEntries(
    LOOK_PATHS.flatMap((path) => {
      const value = entryOf(properties, path);
      return value === undefined ? [] : [[path, value] as const];
    }),
  );

/** What a look comes to where it leaves something out. */
const unsaid = (look: Properties, path: string) =>
  BUILT_IN_PROPERTIES[path]?.default ?? textValue(path, (of) => firstValue(entryOf(look, of)));

/** Whether a look comes to that of a style, whatever each of them leaves out. */
export const hasStyle = (look: Properties, style: Properties): boolean =>
  STYLE_PATHS.every((path) =>
    deepEqual(
      entryOf(look, path) ?? unsaid(look, path),
      entryOf(style, path) ?? unsaid(style, path),
    ),
  );

/** What makes a look by itself: what else there is of it only shows along with one of these. */
const LOOK_BASICS: ReadonlySet<string> = new Set([
  "text.font",
  "text.size",
  "text.weight",
  "text.italic",
  "text.color",
  "text.align",
  "text.lineHeight",
  "text.spacing",
  "text.stroke.color",
  "text.shadow.color",
  "text.background.color",
]);

/**
 * Has something look a way, whatever it says now about these `paths`. `under` is what counts where
 * it says nothing. A caption with a look of its own keeps it whatever its track gets later: it says
 * all of the look itself, also what is the same there now, and that there is none of what the look
 * leaves out.
 */
function dress(
  draft: Draft,
  where: readonly string[],
  now: Properties | undefined,
  { look, paths }: { readonly look: Properties; readonly paths: readonly string[] },
  under?: Properties,
): boolean {
  let changed = false;
  for (const path of paths) {
    const below = under && entryOf(under, path);
    let wanted = entryOf(look, path);
    if (wanted === undefined && (below !== undefined || (under && LOOK_BASICS.has(path))))
      wanted = unsaid(look, path);
    const has = now && entryOf(now, path);
    if (deepEqual(wanted, has)) continue;
    changed = true;
    if (wanted === undefined) draft.delete([...where, "properties", path]);
    else draft.set([...where, "properties", path], wanted);
  }
  return changed;
}

const STYLE_MOTIONS: ReadonlySet<string | undefined> = new Set(
  TEXT_STYLE_NAMES.map((name) => (TEXT_STYLES[name] as TextStyle).enter),
);

/**
 * Has a text that comes in the way a style brought come in the way of another one. What somebody
 * chose or took away stays.
 */
function passMotion(draft: Draft, timeline: string, clip: ClipState, style: TextStyle): boolean {
  const { enter } = clip;
  if (!enter || !STYLE_MOTIONS.has(enter.type) || clip.source.kind !== "text") return false;
  if (enter.type === style.enter) return false;
  const text = typeof clip.source.text === "string" ? clip.source.text : "";
  if (enter.values || !deepEqual(enter, motionOf(enter.type, "enter", text))) return false;
  const path = [...clipPath(timeline, clip.id), "enter"];
  if (style.enter === undefined) {
    draft.delete(path);
    return true;
  }
  const next = motionOf(style.enter, "enter", text);
  draft.set(path, next);
  fitTransitions(draft, timeline, { ...clip, enter: next }, parseTime(clip.duration), "end");
  return true;
}

/** Gives texts another look: that of a style, or of another text as it shows. */
export function restyleTexts(
  draft: Draft,
  { timeline, clips, track, style, from }: z.output<typeof TextRestyle>,
): z.output<typeof TextRestyled> {
  const target = timelineOf(draft, timeline);
  const textOf = (id: string): ClipState => {
    const clip = entryOf(target.clips, id) ?? fail("not-found", { kind: "clip", id });
    return clip.source.kind === "text" ? clip : fail("not-text", { kind: "clip", id });
  };
  const source = from === undefined ? undefined : textOf(from);
  const named = style === undefined ? undefined : styleNamed(style);
  const look = onlyLook(
    source
      ? inherited(source, entryOf(target.tracks, source.track)).properties
      : textStyleOf(draft.state, named as TextStyleName),
  );
  const paths = source ? LOOK_PATHS : STYLE_PATHS;
  if (track !== undefined) {
    const home = entryOf(target.tracks, track) ?? fail("not-found", { kind: "track", id: track });
    if (home.kind !== "caption") return fail("not-text", { kind: "track", id: track });
    // What is for all of them has no keys.
    const still = Object.fromEntries(
      Object.entries(look).flatMap(([path, value]) => {
        const first = firstValue(value);
        return first === undefined ? [] : [[path, first] as const];
      }),
    );
    const where = ["timelines", timeline, "tracks", track];
    return { changed: dress(draft, where, home.properties, { look: still, paths }) ? [track] : [] };
  }
  const changed = (clips ?? []).filter((id) => {
    const clip = textOf(id);
    const home = styledBy(clip, entryOf(target.tracks, clip.track));
    const under = home && (home.properties ?? {});
    const where = clipPath(timeline, id);
    const dressed = dress(draft, where, clip.properties, { look, paths }, under);
    const moved = named !== undefined && passMotion(draft, timeline, clip, TEXT_STYLES[named]);
    return dressed || moved;
  });
  return { changed };
}

/** Writes another name wherever a text names the font of an asset: clips, tracks and versions. */
function nameFont(draft: Draft, asset: string, name: string): void {
  const { state } = draft;
  const isIt = (font: unknown) =>
    typeof font === "string" &&
    fontFamilyOf(state, font)?.files.some((file) => file.asset === asset) === true;
  for (const { timeline, clip, track, version } of usesOfFont(state, asset)) {
    const target = timelineOf(draft, timeline);
    const inTimeline = ["timelines", timeline];
    for (const path of FONT_PROPERTIES) {
      if (version !== undefined && clip !== undefined) {
        const said = entryOf(entryOf(target.overrides, version)?.clips, clip)?.properties;
        const change = entryOf(said, path);
        const where = ["overrides", version, "clips", clip, "properties", path];
        if (isIt(change?.value)) draft.set([...inTimeline, ...where], { ...change, value: name });
        continue;
      }
      const [where, owner] =
        clip === undefined
          ? [["tracks", track as string], entryOf(target.tracks, track as string)]
          : [["clips", clip], entryOf(target.clips, clip)];
      const { properties } = owner as { readonly properties?: Properties };
      if (properties && isIt(entryOf(properties, path))) {
        draft.set([...inTimeline, ...where, "properties", path], name);
      }
    }
  }
}

/**
 * Has every text in the font of an asset go by another font, so that the asset can go. Code of
 * scenes stays as it is.
 */
export function replaceFont(draft: Draft, asset: string, font: string): void {
  const next =
    fontFamilyOf(draft.state, font) ??
    fail("unknown-font", { font, known: fontChoices(draft.state) });
  if (next.files.some((file) => file.asset === asset)) {
    fail("invalid-value", { rule: "replace-same", kind: "asset", id: asset });
  }
  nameFont(draft, asset, next.family);
}

/** Has the texts in a font go along with its new name, unless they have another file by the old one. */
export function renameFont(draft: Draft, asset: string, family: string): void {
  const now = entryOf(draft.state.assets, asset)?.font?.family;
  if (now === undefined || now === family) return;
  if (fontFamilyOf(draft.state, now)?.files.some((file) => file.asset !== asset)) return;
  nameFont(draft, asset, family);
}
