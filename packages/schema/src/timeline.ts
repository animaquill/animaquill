import { z } from "zod";
import {
  Color,
  Duration,
  ExtensionName,
  Id,
  LanguageId,
  Moment,
  Time,
  checkUnique,
  sortById,
  sortByTime,
  sortKeys,
  without,
} from "./basics.ts";
import {
  currentOverrides,
  currentValues,
  isRecord,
  isRetiredSource,
  isRetiredTransition,
  withoutBuses,
} from "./retired.ts";
import { JOIN_ALIGNS, SPEED_CURVE_REACH } from "./transitions.ts";
import { compare, parseTime } from "./time.ts";
import {
  KnownProperties,
  MediaRef,
  PropertyPath,
  PropertyValue,
  StringRef,
  Value,
  checkProperty,
  withoutRetired,
} from "./values.ts";

/**
 * A built-in or plugin effect, for pictures and sounds alike. What it takes are properties of what
 * it is on, `effect.<id>.<parameter>`, so they can have keys like any other: see effects.ts. They
 * used to be in the effect itself, which a file can still have, and reading it drops them.
 */
const EffectFields = z.strictObject({
  /** Unique among the effects of what it is on. */
  id: Id,
  /** One that comes with the editor, or with a plugin, which has a dot. */
  type: ExtensionName,
  /** Off, it does nothing, and keeps its place and its values. */
  enabled: z.boolean().optional(),
  /**
   * When it works, in seconds from the start of the clip on the timeline: from `start` up to
   * `end`. Without `start` it works from the start of the clip, without `end` up to its end, so
   * that it goes along when the clip gets longer. Only what is within the clip counts, and from
   * `start` to an `end` that is not after it, it does nothing.
   */
  start: Time.optional(),
  end: Time.optional(),
});

export const Effect = z.preprocess(
  (value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value) && "properties" in value
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "properties"))
      : value,
  EffectFields,
);

/** Effects in the order they work, each id once. */
const Effects = z.array(Effect).superRefine((effects, context) => {
  const seen = new Set<string>();
  effects.forEach((effect, index) => {
    if (seen.has(effect.id)) {
      context.addIssue({
        code: "custom",
        path: [index, "id"],
        message: `效果 ID 重复：${effect.id}`,
      });
    }
    seen.add(effect.id);
  });
});

const Text = z.union([z.string(), StringRef]);

const TextWord = z.strictObject({ text: z.string(), time: Time });

/**
 * What texts were called before titles and captions were one kind of clip (2026-12-22). A file that
 * still has it opens with a text.
 */
const RETIRED_TEXT_KIND = "caption";

function withTextKind(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  return (value as { kind?: unknown }).kind === RETIRED_TEXT_KIND
    ? { ...value, kind: "text" }
    : value;
}

/** What a clip shows or plays. */
const KnownSource = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("video"), media: MediaRef }),
  z.strictObject({ kind: z.literal("image"), media: MediaRef }),
  z.strictObject({ kind: z.literal("audio"), media: MediaRef }),
  /** Real HTML, CSS, SVG and JavaScript from scenes/. */
  z.strictObject({ kind: z.literal("scene"), scene: Id }),
  /** Sound made by code in sounds/. One program can have several outputs. */
  z.strictObject({
    kind: z.literal("sound"),
    sound: Id,
    output: z.string().min(1).optional(),
  }),
  /** Another timeline. It follows the language and format of the one it is in. */
  z.strictObject({ kind: z.literal("timeline"), timeline: Id }),
  z.strictObject({ kind: z.literal("color"), color: Color }),
  /** Text: a title on a track of pictures, a caption on a track of those. See `text.*`. */
  z.strictObject({
    kind: z.literal("text"),
    /** A new line is a new line. */
    text: Text,
    /** The same in another language, below it and with a look of its own. */
    second: Text.optional(),
    /**
     * Words to make stand out, wherever they are in either text: the words themselves, as places
     * would be wrong as soon as something before them changes.
     */
    emphasis: z.array(z.string().min(1)).optional(),
    /** Each word of `text` with its moment on the clip's clock, to color it once it was said. */
    words: z.array(TextWord).optional(),
  }),
]);

/**
 * Content types come as plugins, so a project can contain a kind this build does not know. It is
 * kept as it is. Plugin kinds have a dot, which keeps a typo in a built-in kind an error.
 */
const PluginSource = z
  .looseObject({
    // Without `abort`, zod blames only this pattern for whatever is wrong with a kind it knows.
    kind: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/, { abort: true }),
  })
  .overwrite(({ kind, ...rest }) => ({ kind, ...sortKeys(rest) }));

export const ClipSource = z.preprocess(withTextKind, z.union([KnownSource, PluginSource]));

/** The kinds this editor knows. Any other shows and plays nothing. */
export const CLIP_KINDS: readonly string[] = KnownSource.options.map(
  ({ shape }) => shape.kind.value,
);

/** x within 0 and 1. */
const share = z.number().min(0).max(1);

/**
 * y within −10 and 10: past 0 and 1 is a transition that overshoots, and that far is more than any
 * overshoot that people would want. Without a limit a number like 1e308 makes the progress NaN.
 */
const reach = z.number().min(-SPEED_CURVE_REACH).max(SPEED_CURVE_REACH);

/** How a transition gets along over its time, as in CSS `cubic-bezier()`. */
export const TransitionCurve = z.tuple([share, reach, share, reach]);

/** What a transition is, how long it takes and how it gets along. See transitions.ts. */
const transitionFields = {
  /** One that comes with the editor, or with a plugin, which has a dot. */
  type: ExtensionName,
  duration: Duration,
  /** Without it the speed is even. */
  curve: TransitionCurve.optional(),
  /**
   * What it sets for the properties that it says it has, such as which way a wipe goes, each one
   * plain value: none can have keys. What it leaves out is the default.
   */
  values: z.record(PropertyPath, Value).overwrite(sortKeys).optional(),
};

/** The fields of a transition, what commands take apart and put together again. */
export const TransitionShape = z.strictObject(transitionFields);

/**
 * What transitions had once: kinds of one by name, such as which way a wipe goes, which are values
 * of its properties now (2026-11-09). Reading drops it, and what it said is the default again.
 */
const RETIRED_TRANSITION_FIELDS = ["variant"];

/** At the start or the end of a clip, from nothing to the clip or from the clip to nothing. */
export const Transition = z.preprocess(without(RETIRED_TRANSITION_FIELDS), TransitionShape);

export const LEAST_SPEED = 0.1;
export const MOST_SPEED = 100;
/** A speed is exact within this many places, so that times worked out from it are exact as well. */
export const SPEED_PLACES = 6;

/** Whether a number is a speed that something can play at. Standing still, 0, is not one of them. */
export const isSpeed = (value: number): boolean =>
  value >= LEAST_SPEED && value <= MOST_SPEED && Number(value.toFixed(SPEED_PLACES)) === value;

const SPEED_MESSAGE = `速度要在 ${LEAST_SPEED} 到 ${MOST_SPEED} 之间，最多 ${SPEED_PLACES} 位小数`;
const Speed = z.number().refine(isSpeed, SPEED_MESSAGE);

/** How fast a clip goes at a moment of its media. */
export const SpeedPoint = z.strictObject({ at: Time, speed: Speed });

/**
 * How the clock of a clip goes along its media, see the project format. Without it both are the
 * same. Commands work out `zero` and `until`; people and AI say how fast.
 */
export const ClipTime = z.strictObject({
  /** One speed for all of it, 0 to stand still, or points in the media that it changes between. */
  speed: z.union([
    z.number().refine((value) => value === 0 || isSpeed(value), `${SPEED_MESSAGE}，0 是定格`),
    z
      .array(SpeedPoint)
      .min(2)
      .superRefine((points, context) => {
        points.forEach(({ at }, index) => {
          const [previous, first] = [points[index - 1], points[index - 2]];
          if (!previous) return;
          const order = compare(parseTime(previous.at), parseTime(at));
          const third = order === 0 && first !== undefined && first.at === at;
          if (order <= 0 && !third) return;
          context.addIssue({
            code: "custom",
            path: [index, "at"],
            message: "速度点要按素材时间从小到大排列，同一时刻最多两个",
          });
        });
      }),
  ]),
  /** Backwards. A speed is never less than zero: which way it goes is said here. */
  reverse: z.boolean().optional(),
  /** The media time where the clock reads 0. Without it 0. */
  zero: Moment.optional(),
  /**
   * The media time that the clip goes up to, where its end had to go to the nearest frame. Whoever
   * changes the speed again starts from this one, so that going back gives the same length.
   */
  until: Moment.optional(),
});

/**
 * The kinds of sources whose clips can have a `time`: what plays along a media time. Of the images
 * only those that move do, and it does nothing for the others.
 */
export const TIMED_KINDS: readonly string[] = [
  "video",
  "audio",
  "image",
  "scene",
  "sound",
  "timeline",
];

/** What a clip does when a section gets longer, for example because English takes more time. */
const SectionFit = z.enum(["stretch", "hold", "span"]);

export const Clip = z.strictObject({
  id: Id,
  name: z.string().optional(),
  /** On the timeline of the master version. */
  start: Time,
  duration: Duration,
  source: ClipSource,
  /**
   * What the clock of the clip reads at its first frame. Keys are on this clock, so trimming and
   * cutting a clip leave them alone. Without `time` it is also where in the source it begins.
   */
  offset: Time.optional(),
  /** How the clock goes along the media, when that is not at its own speed. */
  time: ClipTime.optional(),
  /**
   * Which second of the media the code of a scene or a sound takes the clip to end at, when that is
   * later than the last one it gets to: a cut leaves it here on a part that does not get there any
   * more, so that this part goes on as if nothing had been cut. Without it, or when it is earlier,
   * the last one the clip gets to.
   */
  sourceEnd: Time.optional(),
  loop: z.boolean().optional(),
  /** From nothing to the clip, from its start on. */
  enter: Transition.optional(),
  /** From the clip to nothing, up to its end. */
  exit: Transition.optional(),
  /** Left out of this version, or of the master when a version shows it. */
  hidden: z.boolean().optional(),
  /** A sketch to look at an idea. Never part of an export. */
  draft: z.boolean().optional(),
  /** Clips with the same link move together, like the picture and sound of a video. */
  link: Id.optional(),
  sectionFit: SectionFit.optional(),
  properties: KnownProperties.optional(),
  effects: Effects.optional(),
});

/**
 * What the format had once and has no more. A file that still has it opens without it: the format
 * was not out yet, so this is no migration and no new version. See the project format.
 */
/** What clips and tracks had before transitions. */
const RETIRED_CLIP_FIELDS = ["fadeIn", "fadeOut"];
const RETIRED_TRANSITIONS = "transitions";
/** Of the mix there were what a track sent to buses, and which bus it went to; `group` was a name. */
const RETIRED_TRACK_FIELDS = [RETIRED_TRANSITIONS, "sends", "output", "group"];

/** A clip as a file has it, without fades, transitions and values that the format has no more. */
function currentClip(value: unknown): unknown {
  const clip = without(RETIRED_CLIP_FIELDS)(value);
  if (!isRecord(clip)) return clip;
  const gone = ["enter", "exit"].filter((edge) => isRetiredTransition(clip[edge]));
  const properties = currentValues(clip["properties"]);
  if (properties === undefined) gone.push("properties");
  return without(gone)(properties === clip["properties"] ? clip : { ...clip, properties });
}

/**
 * A track as a file has it, without what the format has no more: fields of its own, clips that have
 * nothing left to show, the joins at the edges of those, and joins that are no transition any more.
 */
function currentTrack(value: unknown): unknown {
  const track = without(RETIRED_TRACK_FIELDS)(value);
  if (!isRecord(track) || !Array.isArray(track["clips"])) return track;
  const isGone = (clip: unknown) => isRecord(clip) && isRetiredSource(clip["source"]);
  const gone = new Set<unknown>(
    track["clips"].filter(isGone).map((clip) => (clip as Record<string, unknown>)["id"]),
  );
  const isJoinGone = (join: unknown) =>
    isRetiredTransition(join) ||
    (isRecord(join) && (gone.has(join["from"]) || gone.has(join["to"])));
  const { clips, joins } = track;
  return {
    ...track,
    ...(gone.size > 0 && { clips: (clips as unknown[]).filter((clip) => !isGone(clip)) }),
    ...(Array.isArray(joins) && { joins: joins.filter((join) => !isJoinGone(join)) }),
  };
}

/**
 * A timeline as a file has it, without what the format has no more outside of its tracks: buses,
 * and its grid of beats, `beatGrid`.
 */
function currentTimeline(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const { mix: was, beatGrid, ...rest } = value;
  const mix = withoutBuses(was);
  if (mix === was && beatGrid === undefined) return value;
  return mix === undefined ? rest : { ...rest, mix };
}

/**
 * Where a timeline file, as JSON, still has fades the way they were before transitions, which
 * reading it drops: the first place, as a path in the file, or nothing when there is none.
 */
export function retiredFieldOf(file: unknown): string | undefined {
  if (!isRecord(file) || !Array.isArray(file["tracks"])) return undefined;
  for (const [index, track] of file["tracks"].entries()) {
    if (!isRecord(track)) continue;
    if (Object.hasOwn(track, RETIRED_TRANSITIONS)) return `tracks.${index}.${RETIRED_TRANSITIONS}`;
    const clips = Array.isArray(track["clips"]) ? track["clips"] : [];
    for (const [at, clip] of clips.entries()) {
      const old = isRecord(clip) && RETIRED_CLIP_FIELDS.find((name) => Object.hasOwn(clip, name));
      if (old) return `tracks.${index}.clips.${at}.${old}`;
    }
  }
  return undefined;
}

const Clips = z
  .array(z.preprocess(currentClip, Clip))
  .overwrite((clips) => sortByTime(clips, (clip) => clip.start));

/** On the cut between two clips that follow each other on its track, from the first to the second. */
export const Join = z.preprocess(
  without(RETIRED_TRANSITION_FIELDS),
  z.strictObject({
    id: Id,
    from: Id,
    to: Id,
    ...transitionFields,
    /** Where it is around the cut. Without it, half before and half after. */
    align: z.enum(JOIN_ALIGNS).optional(),
  }),
);

const Joins = z.array(Join).overwrite(sortById);

const trackBase = {
  id: Id,
  name: z.string().optional(),
  locked: z.boolean().optional(),
};

/** The tracks of a timeline, with what they take as their clips, see `TimelineOutline`. */
const tracksOf = <C extends z.ZodType>(clips: C) =>
  z.discriminatedUnion("kind", [
    z.strictObject({
      ...trackBase,
      kind: z.literal("video"),
      hidden: z.boolean().optional(),
      clips,
      joins: Joins.optional(),
    }),
    z.strictObject({
      ...trackBase,
      kind: z.literal("audio"),
      /** Voice follows the language, music plays across sections. */
      role: z.enum(["voice", "music", "effects"]).optional(),
      muted: z.boolean().optional(),
      solo: z.boolean().optional(),
      clips,
      joins: Joins.optional(),
      properties: KnownProperties.optional(),
      effects: Effects.optional(),
    }),
    z.strictObject({
      ...trackBase,
      kind: z.literal("caption"),
      hidden: z.boolean().optional(),
      clips,
      /** How its captions look and where they are, for what they do not say themselves. No keys. */
      properties: KnownProperties.optional(),
      /** How each of its captions comes and goes, unless it says so itself. */
      enter: Transition.optional(),
      exit: Transition.optional(),
    }),
  ]);

export const Track = tracksOf(Clips);

/** What the tracks of sound come to in the end. Tracks hold their own part of the mix. */
export const Mix = z.strictObject({
  master: z
    .strictObject({ properties: KnownProperties.optional(), effects: Effects.optional() })
    .optional(),
});

/**
 * A stretch of the timeline. Sections end to end make up its length, in every language. One without
 * a duration goes on to the end of the last clip: as the last section, that makes the timeline as
 * long as what is on it.
 */
export const Section = z.strictObject({
  id: Id,
  name: z.string().optional(),
  duration: Duration.optional(),
});

export const Marker = z.strictObject({
  id: Id,
  time: Time,
  name: z.string().optional(),
  note: z.string().optional(),
  color: Color.optional(),
  duration: Duration.optional(),
});

const SOURCES_BY_TRACK: Readonly<Record<string, ReadonlySet<string>>> = {
  video: new Set(["video", "image", "scene", "timeline", "color", "text"]),
  audio: new Set(["audio", "sound", "timeline"]),
  caption: new Set(["text"]),
};

/**
 * Whether a track of this kind can hold a clip of this kind. Plugin kinds decide for themselves. A
 * document from before texts still has them by the name they had, see `RETIRED_TEXT_KIND`.
 */
export const canHold = (track: string, source: string): boolean =>
  source.includes(".") ||
  SOURCES_BY_TRACK[track]?.has(source === RETIRED_TEXT_KIND ? "text" : source) === true;

/** What the rules of a whole timeline look at of its clips, see `checkTimeline`. */
interface OutlinedTimeline {
  readonly sections: readonly { readonly id: string }[];
  readonly markers?: readonly { readonly id: string }[] | undefined;
  readonly tracks: readonly {
    readonly id: string;
    readonly kind: string;
    readonly joins?: readonly { readonly id: string }[] | undefined;
    readonly clips: readonly { readonly id: string; readonly source: { readonly kind: string } }[];
  }[];
}

const timelineOf = <T extends z.ZodType>(track: T) =>
  z.preprocess(
    currentTimeline,
    z
      .strictObject({
        name: z.string().min(1),
        background: Color.optional(),
        /** At least one. End to end they are the length of the timeline, kept nowhere else. */
        sections: z.array(Section).min(1),
        markers: z
          .array(Marker)
          .overwrite((markers) => sortByTime(markers, (marker) => marker.time))
          .optional(),
        /** The first track is at the back of the picture. */
        tracks: z.array(z.preprocess(currentTrack, track)),
        mix: Mix.optional(),
      })
      .superRefine((timeline, context) => checkTimeline(timeline as OutlinedTimeline, context)),
  );

export const Timeline = timelineOf(Track);

/**
 * A timeline with each of its clips only as far as the rules of the whole timeline look at it: its
 * id and the kind of what it shows. A timeline is valid when this is and every clip is a valid
 * `Clip` on its own, so that a large one can be checked again by what changed of it.
 */
export const TimelineOutline = timelineOf(
  tracksOf(z.array(z.looseObject({ id: z.string(), source: z.looseObject({ kind: z.string() }) }))),
);

/** What only a whole timeline can tell: ids it shares, and what its tracks can hold. */
function checkTimeline(
  timeline: OutlinedTimeline,
  context: { addIssue(issue: { code: "custom"; path: PropertyKey[]; message: string }): void },
): void {
  const seen = new Map<string, string>();
  const claim = (id: string, path: (string | number)[]) => {
    if (seen.has(id)) {
      context.addIssue({ code: "custom", path, message: `ID 重复：${id}` });
    }
    seen.set(id, id);
  };
  timeline.sections.forEach((section, index) => claim(section.id, ["sections", index, "id"]));
  checkUnique(timeline.markers ?? [], context, (index) => ["markers", index, "id"]);
  const joins = new Set<string>();
  timeline.tracks.forEach((track, trackIndex) => {
    claim(track.id, ["tracks", trackIndex, "id"]);
    if (track.kind !== "caption") {
      const path = (index: number) => ["tracks", trackIndex, "joins", index, "id"];
      checkUnique(track.joins ?? [], context, path, joins);
    }
    track.clips.forEach((clip, clipIndex) => {
      const path = ["tracks", trackIndex, "clips", clipIndex];
      claim(clip.id, [...path, "id"]);
      const { kind } = clip.source;
      if (!canHold(track.kind, kind)) {
        context.addIssue({
          code: "custom",
          path: [...path, "source", "kind"],
          message: `${track.kind} 轨道不能放 ${kind} 片段`,
        });
      }
    });
  });
}

/** A change a version makes, with the master value it was based on. */
const Change = <T extends z.ZodType>(value: T) => z.strictObject({ value, base: value.optional() });

const ClipChanges = z.strictObject({
  start: Change(Time).optional(),
  duration: Change(Duration).optional(),
  offset: Change(Time).optional(),
  hidden: Change(z.boolean()).optional(),
  source: Change(ClipSource).optional(),
  properties: z
    .preprocess(withoutRetired, z.record(PropertyPath, Change(PropertyValue)))
    .overwrite(sortKeys)
    .superRefine((properties, context) => {
      for (const [path, { value }] of Object.entries(properties)) {
        checkProperty(path, value, (message) => {
          context.addIssue({ code: "custom", path: [path, "value"], message });
        });
      }
    })
    .optional(),
});

/**
 * What a language, a format or one version changes. Nothing can be added here: every object exists
 * in the master, so every difference points at something that has a stable id.
 */
export const Overrides = z.preprocess(
  currentOverrides,
  z
    .strictObject({
      scope: z.strictObject({ language: LanguageId.optional(), format: Id.optional() }),
      sections: z
        .record(Id, z.strictObject({ duration: Change(Duration) }))
        .overwrite(sortKeys)
        .optional(),
      clips: z.record(Id, ClipChanges).overwrite(sortKeys).optional(),
    })
    .refine(({ scope }) => scope.language ?? scope.format, "scope 至少要有 language 或 format"),
);

export type ClipSource = z.output<typeof ClipSource>;
export type Clip = z.output<typeof Clip>;
export type ClipTime = z.output<typeof ClipTime>;
export type SpeedPoint = z.output<typeof SpeedPoint>;
export type Transition = z.output<typeof Transition>;
export type Join = z.output<typeof Join>;
export type Track = z.output<typeof Track>;
export type Timeline = z.output<typeof Timeline>;
export type Overrides = z.output<typeof Overrides>;
