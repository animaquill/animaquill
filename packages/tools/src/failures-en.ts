import type {
  CommandFailure,
  FailureCode,
  FailureParams,
  InvalidValue,
  ParamIssue,
} from "@animaquill/core";
import {
  BUILT_IN_TRANSITIONS,
  EFFECT_TYPES,
  SUPPORTED_TRANSITIONS,
  isTextMotion,
} from "@animaquill/schema";
import { englishRule } from "./issues.ts";
import { seconds, shownTimes } from "./times.ts";

/**
 * What a failure says to AI, in English, from its code and parameters: what went wrong, and where
 * it helps, what to do about it. The editor says the same to people in its own words, see
 * `failures.*` of its texts. Every code has its words here, which the tests hold to.
 */

type Texts = {
  readonly [C in FailureCode]: (params: FailureParams<C>, failure: CommandFailure) => string;
};

type Rule = InvalidValue["rule"];
type RuleTexts = {
  readonly [R in Rule]: (params: Extract<InvalidValue, { readonly rule: R }>) => string;
};

const list = (items: readonly string[]) => items.map((item) => JSON.stringify(item)).join(", ");

const KIND_WORDS: Readonly<Record<string, string>> = {
  timeline: "timeline",
  section: "section",
  track: "track",
  clip: "clip",
  marker: "marker",
  join: "join",
  effect: "effect",
  scene: "scene",
  sound: "sound",
  asset: "asset",
  note: "note",
  format: "picture format",
  file: "file",
  folder: "folder of a scene or sound",
  property: "property",
  key: "key at time",
  parameter: "effect parameter",
};

const word = (kind: string) => KIND_WORDS[kind] ?? kind;

const EXPECTS: Readonly<Record<string, string>> = {
  number: "a number",
  boolean: "true or false",
  text: "a string",
  font: "the name of a font",
  asset: "an asset reference",
  color: 'a color "#rrggbb" or "#rrggbbaa"',
  numbers: "an array of numbers",
};

export const INVALID_VALUE_TEXTS: RuleTexts = {
  format: ({ path, message }) => {
    // The rule of a value can name its path itself, as the rules of properties do.
    const rule = englishRule(message);
    return path !== "" && rule.startsWith(`${path} `)
      ? `${rule}.`
      : `${path || "The value"} ${rule}.`;
  },
  "retired-property": ({ path }) =>
    path === "time.speed"
      ? "The speed of a clip is no property: clip.setSpeed changes it."
      : path.startsWith("caption.")
        ? `There is no property ${path} any more: how a text looks is text.* now, such as text.size.`
        : `There is no property ${path} any more: cropping is an effect now (effect.add with type "crop").`,
  "speed-kind": ({ clip, kind }) =>
    `Clip ${clip} is ${an(kind)} clip and has no speed: only video, audio, scenes, sounds, timelines and images that move do. How long it shows is clip.trim.`,
  "freeze-kind": ({ clip, kind }) =>
    `Clip ${clip} is ${an(kind)} clip: only video, scenes, timelines and images that move can stand still. For a sound to wait, list it in together.`,
  "speed-range": ({ clip, speed, least, most }) =>
    `Clip ${clip} would go at ${speed}: a speed is between ${least} and ${most} (2 is twice as fast).`,
  "speed-or-duration": () =>
    "Give speed or duration, not both. reverse alone is for clips that go at one speed: one that stands still or changes its speed needs a speed too.",
  "speed-lengths": () =>
    "One duration only fits clips that are as long as each other: give speed, or change each clip on its own.",
  type: ({ path, expects, length }) =>
    `${path} has to be ${length === undefined ? EXPECTS[expects] : `an array of ${length} numbers`}.`,
  min: ({ path, min }) => `${path} cannot be less than ${min}.`,
  max: ({ path, max }) => `${path} cannot be more than ${max}.`,
  choice: ({ path, options }) => `${path} has to be one of ${list(options)}.`,
  "unknown-property": ({ path, transition }) => `Transition ${transition} has no property ${path}.`,
  "no-keys": ({ path }) => `Properties of transitions cannot have keys: ${path}.`,
  "not-a-path": ({ path }) => `${JSON.stringify(path)} is no property path.`,
  "rename-same": ({ path }) => `A property cannot be renamed to itself: ${path}.`,
  "renamed-twice": ({ path }) => `The same property cannot be renamed twice in one step: ${path}.`,
  "rename-into-one": ({ path }) => `Two properties cannot be renamed to the same path: ${path}.`,
  "scale-numbers-only": () => "Only numbers can be scaled or offset.",
  "track-settings": ({ trackKind }) => `${an(trackKind, true)} track does not have these settings.`,
  "moved-twice": ({ clip }) => `The same clip cannot be moved twice in one step: ${clip}.`,
  "end-before-start": ({ clip }) => `The end of clip ${clip} has to come after its start.`,
  "before-zero": ({ clip }) => `Clip ${clip} would start before the timeline starts, at 0.`,
  "cut-outside": ({ clip, at }) => `${at} is not inside clip ${clip}: a cut has to be within it.`,
  "note-outside": ({ clip, time, from, to }) =>
    `Clip ${clip} is not on at ${time}: it is from ${from} to ${to}, and a note on it is within that.`,
  "key-taken": ({ time }) => `There can be only one key at a time: two at ${time}.`,
  "key-moved-twice": ({ time }) => `The same key cannot be moved twice in one step: ${time}.`,
  "unknown-preset": ({ preset }) =>
    `There is no preset ${JSON.stringify(preset)}: the Key of topic "types/PropertyValue" lists them.`,
  "preset-params": ({ ease }) =>
    `${ease} lacks what it needs or has a value out of range: the Key of topic "types/PropertyValue" says what it takes.`,
  "extend-needs-keys": ({ path }) =>
    `${path} has no keyframes, so there is no before or after: setKey first.`,
  "continue-needs-numbers": ({ path }) =>
    `"continue" goes on at the slope of the ends, which only a number or an angle has; ${path} is not one: "hold", "loop" or "pingpong" work.`,
  "noise-needs-numbers": ({ path }) =>
    `Only numbers, angles and vectors shake; ${path} is not one of them, or has no value to start from yet (setKey one first).`,
  "retime-span": ({ path }) =>
    `retimeKeys on ${path} maps "from" onto "to", and neither can start and end at the same moment.`,
  "keys-collide": ({ path, time }) =>
    `Two of the keys of ${path} would land on one frame at ${time}: stretch less, or leave out "frames".`,
  "effect-outside": () =>
    "An effect has to work within its clip: start and end are from its start.",
  "effect-backwards": () => "The start of an effect has to come before its end.",
  "replace-same": ({ kind, id }) => `The ${kind} to use instead is the same one: ${id}.`,
  "source-kind": ({ clip, sourceKind, asset, version }) =>
    `Clip ${clip}${version === undefined ? "" : ` in version ${version}`} is ${an(sourceKind)} clip and cannot use asset ${asset}.`,
  "join-one-clip": ({ clip }) => `A join goes between two different clips, not ${clip} and itself.`,
  "join-incomplete": ({ join }) => `Join ${join} is incomplete: it can only be removed.`,
  "sound-entry": ({ entry }) =>
    `The entry of a sound has to be a .js or .mjs file, not ${JSON.stringify(entry)}.`,
  "time-outside": ({ path, time, length }) =>
    `${path} ${time} is not before the end of the timeline, which is ${length} seconds long.`,
  "section-edge": ({ path, time }) =>
    `${path} ${time} is where a section starts or ends: a section splits only inside it.`,
  "boundary-outside": ({ path, time, from, to }) =>
    `${path} ${time} is outside the two sections: the boundary has to be after ${from} and before ${to}.`,
  "section-not-last": ({ section }) =>
    `Section ${section} is not the last one: only the last section of a timeline can be without a duration.`,
  "section-without-length": ({ section }) =>
    `The last section, ${section}, ends where the last clip ends, and there are no clips after its start, so it has no length and nothing can come after it. With a duration (section.update) it has one; a new section can also go before it (before: "${section}").`,
  "no-next-section": ({ section }) =>
    `Section ${section} is the last one and ends where the timeline ends: section.update changes its duration.`,
  "range-backwards": ({ path, from, to }) =>
    `${path} goes from ${from} to ${to}: a stretch has to start before it ends.`,
  "one-of": ({ paths }) => `Exactly one of ${paths.join(" and ")} says what to do.`,
  "linked-text": ({ clip }) =>
    `The text of ${clip} is from the string tables, for every language: it cannot be put together with another. clip.update can give it a text of its own.`,
  "range-outside": ({ path, to, length }) =>
    `${path} ${to} is past the end of the timeline, which is ${length} seconds long: a stretch has to be within it.`,
};

function invalidValue(params: InvalidValue): string {
  const text = INVALID_VALUE_TEXTS[params.rule] as (params: InvalidValue) => string;
  return text(params);
}

function paramIssue({ path, issue, message, keys }: ParamIssue): string {
  const where = path === "" ? "the parameters" : path;
  if (issue === "unrecognized_keys" && keys) return `${where}: unknown parameter ${list(keys)}`;
  return `${where}: ${englishRule(message)}`;
}

const TEXT_MOTIONS = SUPPORTED_TRANSITIONS.picture.enter.filter(isTextMotion);
const PICTURE_TRANSITIONS = SUPPORTED_TRANSITIONS.picture.enter.filter(
  (type) => !isTextMotion(type),
);

const MISSING_TRANSITION: Readonly<Record<string, (why: Record<string, string>) => string>> = {
  unknown: ({ type }) =>
    `There is no transition ${type}. Built-in transitions: ${PICTURE_TRANSITIONS.join(", ")} for pictures; ${TEXT_MOTIONS.join(", ")} for enter and exit of text clips; ${Object.keys(BUILT_IN_TRANSITIONS.sound).join(", ") || "none"} for sound.`,
  plugin: ({ type }) => `Transition ${type} comes from a plugin that is not installed.`,
  use: ({ type, use }) => `Transition ${type} cannot be used as ${use}.`,
  media: ({ type, media }) => `Transition ${type} does not work on ${media}.`,
  source: ({ type }) => `Transition ${type} only works on text clips.`,
};

const MISSING_EFFECT: Readonly<Record<string, (why: Record<string, string>) => string>> = {
  unknown: ({ type }) =>
    `There is no effect ${type}. Built-in effects: ${EFFECT_TYPES.join(", ")}.`,
  plugin: ({ type }) => `Effect ${type} comes from a plugin that is not installed.`,
  media: ({ type, media }) => `Effect ${type} does not work on ${media}.`,
};

export const FAILURE_TEXTS: Texts = {
  "invalid-params": ({ issues }) =>
    `The parameters do not fit: ${issues.map(paramIssue).join("; ")}.`,
  "unknown-command": ({ command }) => `There is no operation ${command}; aq_guide lists them.`,
  "user-only": ({ command, param }) =>
    param !== undefined
      ? `Only the user can use the parameter ${param}${command ? ` of ${command}` : ""}; the operation works without it.`
      : command !== undefined
        ? `Only the user can do ${command}. `
        : "Only the user can change the tags of the project.",
  "project-locked": () =>
    "The project has a tag that locks it; every change is refused until the user removes the tag.",
  "missing-updates": () =>
    "Changes of another window are still arriving; the same call works once they are in, usually within seconds.",
  conflict: () =>
    "Somebody else changed what you are changing after you last read it; a change sent after reading it again is checked against what was read then.",
  "stale-revision": () =>
    "The project was reopened since you read it, so what you read before is out of date; objects read again after the reopen can be changed.",
  "would-break-document": ({ file, path, message }) =>
    `This would make ${file} invalid at ${path || "the top"} (${path || "it"} ${englishRule(message)}). Often an id that is taken or a value out of range.`,
  "not-found": ({ kind, id, clip, why }) => {
    if (why !== undefined) {
      const missing = why as unknown as Record<string, string>;
      return MISSING_EFFECT[missing.reason ?? ""]?.(missing) ?? `There is no effect ${id}.`;
    }
    return `There is no ${word(kind)} ${id}${clip === undefined ? "" : ` on clip ${clip}`}.`;
  },
  "id-taken": ({ kind, id, by }) =>
    `The id ${id} is taken by a ${word(by)}${by === kind ? "" : ` (sections, tracks and clips of a timeline share their ids)`}. Without an id, a new one is made.`,
  "wrong-track": ({ trackKind, holds, sourceKind, media }) =>
    holds === "clip"
      ? `${an(trackKind, true)} track cannot hold ${sourceKind ? `${an(sourceKind)} clip` : "this clip"}: ${trackFor(sourceKind)}`
      : holds === "effect"
        ? media === "sound"
          ? `This is an effect of sound: it goes on clips on audio tracks, on audio tracks themselves (track) and on the master (master), not on a clip on ${an(trackKind)} track.`
          : media === "picture"
            ? `This is an effect of pictures: it goes on clips on video tracks, not on a clip on ${an(trackKind)} track; sound takes eq, compressor, limiter and reverb.`
            : `${an(trackKind, true)} track takes no effects: only audio tracks (track) and clips on video and audio tracks have them.`
        : holds === "caption"
          ? `That clip is no caption: it is ${an(sourceKind ?? "other")} clip on ${an(trackKind)} track, and captions are text clips on tracks of captions.`
          : `${an(trackKind, true)} track cannot have joins; joins go between clips on video and audio tracks.`,
  overlap: ({ clips, moved }) =>
    moved
      ? `Clips would land on the same place: ${clips.map((clip) => clip.id).join(", ")}; moved clips cannot overlap each other.`
      : `There are clips in the way: ${clips.map((clip) => clip.id).join(", ")}; overlap: "overwrite" cuts them away.`,
  "ripple-blocked": ({ clips, tracks }) =>
    `Clips ${clips.map((clip) => clip.id).join(", ")} are in the time that would be taken out, on tracks ${tracks.join(", ")}, which move with it: nothing moved. rippleTracks without those tracks leaves them where they are.`,
  "would-vanish": ({ clips }) =>
    `Clips ${clips.map((clip) => clip.id).join(", ")} would get shorter than one frame along with the speed: nothing changed. A slower speed works, or making them longer or removing them first, or rippleTracks without their tracks.`,
  "caption-overlap": ({ overlaps, count }) => {
    const pairs = overlaps.map(
      ({ first, second, by }) =>
        `${first.id} ${JSON.stringify(first.text)} and ${second.id} ${JSON.stringify(second.text)} by ${by} s`,
    );
    const more = count > overlaps.length ? `; and ${count - overlaps.length} more` : "";
    return `Captions of one track would overlap: ${pairs.join("; ")}${more}. Nothing gets cut short by itself.`;
  },
  "text-not-found": ({ find }) =>
    `No caption that this is about has ${JSON.stringify(find)} in it; texts are compared as they are written, and those from the string tables are not looked at.`,
  "unknown-text-style": ({ style, known }) =>
    `There is no text style ${JSON.stringify(style)}; there are: ${known.join(", ")}.`,
  "unknown-font": ({ font, known }) =>
    `Neither the project nor the editor has a font ${JSON.stringify(font)}, and fonts of the computer are never used; there are: ${known.join(", ")}.`,
  "not-text": ({ kind, id }) =>
    kind === "track"
      ? `Track ${id} holds no captions: a style goes on a whole track only for captions; on other tracks, on text clips (clips).`
      : `Clip ${id} is no text: styles go on text clips, titles and captions.`,
  "not-subtitles": () =>
    'Nothing in there reads as a subtitle: SRT and WebVTT have lines such as "00:00:01,000 --> 00:00:03,500" with the text below.',
  "not-adjacent": ({ from, to, why }) =>
    why === "captions"
      ? `Captions ${from} and ${to} do not follow each other on one track.`
      : why === "tracks"
        ? `Clips ${from} and ${to} are on different tracks: a join needs both on one track.`
        : `There is a gap between clips ${from} and ${to}: a join needs the second to start where the first ends.`,
  "last-section": ({ timeline }) => `Timeline ${timeline} needs at least one section.`,
  "source-start": ({ clip }) =>
    `Clip ${clip} would start before what it shows starts: trim its start to a later time.`,
  "source-end": ({ clip }) =>
    `Clip ${clip} would go on after what it shows ends: end it earlier with clip.trim, or set loop: true with clip.update.`,
  "transition-missing": ({ why }) => {
    const missing = why as unknown as Record<string, string>;
    return MISSING_TRANSITION[missing.reason ?? ""]?.(missing) ?? "There is no such transition.";
  },
  "transition-unsupported": ({ type, media, use }) =>
    `This editor cannot do ${type} as ${use} on ${media} yet.`,
  "transition-too-long": ({ why, longest }) =>
    why === "edges"
      ? "The enter and exit transitions together would be longer than the clip."
      : why === "join"
        ? "This transition and the join at the other end would be longer than the clip."
        : why === "longest"
          ? `The join is too long: at most ${longest} seconds here.`
          : "There is no room for a join at this cut.",
  "not-animatable": ({ path, track }) =>
    track === undefined
      ? `${path} cannot have keys.`
      : `${path} of track ${track} cannot have keys: it is for all captions of the track. Keys go on a clip.`,
  "frozen-content": ({ clip, path }) =>
    `Clip ${clip} stands still, so keys on ${path} would do nothing: write one value, or use a clip that plays.`,
  "wrong-target": ({ path, target, track, kind, takes }) =>
    target === "master"
      ? `The master has no ${path}: it takes ${takes.join(", ")}.`
      : takes.length > 0
        ? `Track ${track ?? ""} has no ${path}: a track of ${kind === "caption" ? "captions" : "sound"} takes ${takes.join(", ")}.`
        : `Track ${track ?? ""} has no ${path}: it is a ${kind ?? ""} track, and only tracks of sound (audio.volume, audio.pan and effect.*) and of captions (text.*, transform.*, opacity) have properties.`,
  "not-applicable": ({ field, target }) =>
    `${field} does nothing on ${target === "master" ? "the master" : "a track"}: its effects work all along. Only effects of clips have start and end.`,
  "join-taken": ({ join }) => `This cut has a join already: ${join}. join.update changes it.`,
  "asset-in-use": ({ asset, by, file }) =>
    by === "code"
      ? `Code uses asset ${asset} (${file ?? ""}); the asset can be removed once no code refers to it.`
      : by === "text"
        ? `Text is in the font ${asset}; it can be removed once no text, no track and no parameter of a scene names it.`
        : `Asset ${asset} is in use; withUses: true removes the clips that use it too.`,
  "scene-in-use": ({ scene }) =>
    `Scene ${scene} is in use; withUses: true removes the clips that use it too.`,
  "sound-in-use": ({ sound }) =>
    `Sound ${sound} is in use; withUses: true removes the clips that use it too.`,
  "entry-in-use": ({ path, why }) =>
    why === "remove"
      ? `${path} is the entry of its scene or sound.`
      : `${path} is an entry and cannot leave its folder.`,
  "missing-entry": ({ kind, entry }) =>
    `The entry of the ${kind} is not there: ${entry}. The entry has to be one of its files.`,
  "path-taken": ({ path, by }) =>
    by === "manifest"
      ? `${path} is where the folder keeps its own manifest.`
      : `There is a ${by} at ${path} already.`,
  "file-too-large": ({ path, limit }) => `${path} is larger than ${limit / 1024 ** 2} MiB.`,
  "runtime-too-new": ({ runtime, current }) =>
    `Runtime ${runtime} is newer than this editor's ${current}: the runtime it takes is ${current}.`,
  "invalid-value": invalidValue,
  "not-moved": ({ clip }) => `This batch did not take away clip ${clip}.`,
  "note-done": ({ note }) => `The user marked note ${note} as done: only the user opens it again.`,
  "not-in-use": ({ kind, id }) => `No clip uses the ${kind} ${id}.`,
  "font-unavailable": ({ reason, fonts, paths }) => {
    const names = fonts.join(", ");
    switch (reason) {
      case "access":
        return `The change uses ${names}, whose file goes into the project folder, and the browser does not let the editor write there now. The same call works once the user has allowed access to the folder in the editor.`;
      case "occupied":
        return `The change uses ${names}, whose file goes to ${paths.join(", ")} in the project folder, and another file is there. The same call works once the user has moved or renamed that file.`;
      case "write":
        return `The change uses ${names}, whose file could not be written to ${paths.join(", ")} in the project folder, as when the disk is full or another program holds the file.`;
      default:
        return `The files of these fonts could not be had: ${names}. A font of the editor is downloaded the first time it is used, and works without a network from then on; the same call works once there is one, and fonts the project has work now.`;
    }
  },
  "nothing-to-undo": () => "There is nothing to undo.",
  "undo-one-by-one": () => "The user's own changes are undone one at a time.",
  "undo-blocked": (_, { obstacle }) =>
    obstacle === "inUse"
      ? "Nothing could be undone: other things use it, or what it uses is gone."
      : "Nothing could be undone: others changed it since.",
  "invalid-file": ({ path }) => `${path} does not fit the project format, so it did not come in.`,
  "format-mismatch": () => "The format version of the project cannot be changed here.",
  "invalid-batch": ({ path }) =>
    path === undefined ? "The batch of files is malformed." : `The batch has ${path} twice.`,
  "merge-failed": ({ detail }) => `Merging the files went wrong: ${detail}.`,
  "manifest-deleted": () => "animaquill.json is gone from the project folder.",
  "merge-unsettled": () => "Some changes of the files could not be settled.",
  "merge-would-break": ({ why }) =>
    why === "uses-removed"
      ? "The files use what the editor just removed."
      : "The files and what the editor has not written yet would break the project together.",
  "conflict-not-taken": ({ why, file }) =>
    why === "manual"
      ? `Only the user can settle this conflict in ${file}.`
      : why === "changed"
        ? `${file} changed there since the merge, so the conflict is out of date.`
        : why === "not-found"
          ? `The place of the conflict is not in ${file} any more, or not only once.`
          : `Taking the other side would leave something in ${file} pointing at nothing.`,
};

/**
 * The code AI sees for a code of the core: what only people may do is `not-allowed` to AI, and an
 * operation there is not is `unknown-operation`, as the tools say for operations they do not take.
 */
export function aiCode(code: FailureCode): string {
  if (code === "user-only") return "not-allowed";
  if (code === "unknown-command") return "unknown-operation";
  return code;
}

/** The parameters of a failure with their times as results show them. */
function shownParams(params: object): Readonly<Record<string, unknown>> {
  const shown = shownTimes(params) as Readonly<Record<string, unknown>>;
  const { length, longest, kind, id } = shown;
  return {
    ...shown,
    ...(typeof length === "string" && { length: seconds(length) }),
    ...(typeof longest === "string" && { longest: seconds(longest) }),
    ...(kind === "key" && typeof id === "string" && { id: seconds(id) }),
  };
}

/** What a failure says, without its code. */
export function failureWords(failure: CommandFailure): string {
  const text = FAILURE_TEXTS[failure.code] as (
    params: Readonly<Record<string, unknown>>,
    failure: CommandFailure,
  ) => string;
  return text(shownParams(failure.params), failure);
}

/** What a failure says, with its code first, as AI reads it. */
export const failureText = (failure: CommandFailure): string =>
  `${aiCode(failure.code)}: ${failureWords(failure)}`;

/**
 * The same, for a batch of operations: which of them it was, counted from 0 as the parameters are,
 * and what it was. Nothing of a batch is written when one of it fails.
 */
export function operationFailureText(failure: CommandFailure, names: readonly string[]): string {
  const { index } = failure;
  if (index === undefined) return `error ${failureText(failure)} Nothing was written.`;
  const name = names[index];
  const fine =
    index === 0
      ? ""
      : index === 1
        ? "operations[0] was fine; "
        : `operations[0] ${index === 2 ? "and" : "to"} [${index - 1}] were fine; `;
  const after = index < names.length - 1 ? `; operations after [${index}] were not checked` : "";
  return `error ${aiCode(failure.code)} in operations[${index}] (${name}): ${failureWords(failure)}\n${fine}nothing was written${after}`;
}

/** A word with its article: "an audio", "a video". */
function an(noun: string, first = false): string {
  const article = /^[aeiou]/i.test(noun) ? "an" : "a";
  return `${first ? article[0]?.toUpperCase() + article.slice(1) : article} ${noun}`;
}

/** Where a clip of a kind goes. */
function trackFor(kind: string | undefined): string {
  if (kind === "text") return "texts go on video tracks, as titles, and on caption tracks.";
  if (kind === "audio" || kind === "sound") return "sound goes on audio tracks.";
  return "pictures go on video tracks.";
}
