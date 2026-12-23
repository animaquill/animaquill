import { formatTime, parseTime, rational, subtract, type Rational } from "@animaquill/schema";
import { entryOf, orderedSections, timelineLength, type ProjectState } from "../model.ts";
import { buildAudioPlan, buildRenderPlan } from "../render-plan.ts";
import { rangeOf } from "../view.ts";
import { withId, type ProjectProblem } from "./model.ts";

/**
 * Where a timeline has nothing to see: after everything on it, between clips, before the first one,
 * and where sound goes on without a picture. A project can be meant that way, and while people edit
 * it often is like that for a while, so this is no part of `staticProblems`: it is worked out for
 * who asks how finished a timeline is.
 */
export const STRETCH_CODES = ["tail-empty", "gap-empty", "sound-past-picture"] as const;

/** Shorter than this, in seconds, a stretch is rounding, or a cut that is a little off. */
const SHORT = 0.1;
/** Sound may ring out this long after the picture. */
const RINGS_OUT = 1;
/** Of the stretches between clips, this many are told. */
const MOST_GAPS = 5;

/** A stretch of a timeline, in seconds. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
}

/** Until where a timeline has something on it, and where it has nothing to see. In seconds. */
export interface ContentOfTimeline {
  readonly length: number;
  /** Where the last picture ends, and the last sound: 0 where there is none. */
  readonly pictureEnd: number;
  readonly soundEnd: number;
  /** Where the last of both ends, at most `length`. */
  readonly end: number;
  /** Before and between pictures, not after the last one. */
  readonly gaps: readonly Stretch[];
}

/** A time in seconds as the project writes times: with a decimal point, at most three places. */
export const plainSeconds = (seconds: number): string => String(Math.round(seconds * 1000) / 1000);

export function contentOfTimeline(
  state: ProjectState,
  timeline: string,
): ContentOfTimeline | undefined {
  const content = entryOf(state.timelines, timeline);
  const plan = content && buildRenderPlan(state, timeline);
  if (!plan) return undefined;
  const total = timelineLength(content);
  const length = Number(total.n) / Number(total.d);
  // What this version cannot show yet, as a clip of a library, is meant to be seen all the same.
  const clips = Object.values(content.clips).flatMap(({ track, start, duration, hidden }) => {
    const on = entryOf(content.tracks, track);
    if (!on || hidden || ("hidden" in on && on.hidden)) return [];
    const from = secondsOf(start);
    return [{ kind: on.kind, start: from, end: from + secondsOf(duration) }];
  });
  const shown = [...plan.layers.map(rangeOf), ...clips.filter(({ kind }) => kind === "video")]
    .filter(({ start, end }) => end > start)
    .toSorted((a, b) => a.start - b.start);
  const gaps: Stretch[] = [];
  let pictureEnd = 0;
  for (const { start, end } of shown) {
    if (start - pictureEnd > SHORT) gaps.push({ from: pictureEnd, to: Math.min(start, length) });
    pictureEnd = Math.max(pictureEnd, end);
  }
  const sounds = buildAudioPlan(state, timeline).sounds.map(({ end }) => end);
  const soundEnd = Math.max(0, ...sounds);
  return {
    length,
    pictureEnd,
    soundEnd,
    end: Math.min(length, Math.max(pictureEnd, soundEnd, ...clips.map((clip) => clip.end))),
    gaps: gaps.filter(({ from, to }) => to - from > SHORT),
  };
}

function secondsOf(time: string): number {
  try {
    const { n, d } = parseTime(time);
    return Number(n) / Number(d);
  } catch {
    return 0;
  }
}

/** What takes an empty end away: the last section shorter, where the end is all in it. */
function shorterEnd(state: ProjectState, timeline: string, end: number): ProjectProblem["fix"] {
  const content = entryOf(state.timelines, timeline);
  const last = content && orderedSections(content).at(-1);
  if (!last) return undefined;
  const total = timelineLength(content);
  const wanted: Rational = rational(BigInt(Math.round(end * 1000)), 1000n);
  const less = subtract(total, wanted);
  const left = subtract(parseTime(last.duration), less);
  if (left.n <= 0n) return undefined;
  return {
    type: "section.update",
    params: { timeline, section: last.id, duration: formatTime(left) },
  };
}

/** Where a timeline has nothing to see, as problems. One with nothing on it at all has none. */
export function stretchProblems(state: ProjectState, timeline: string): readonly ProjectProblem[] {
  const content = contentOfTimeline(state, timeline);
  if (!content || content.end === 0) return [];
  const { length, end, pictureEnd, soundEnd, gaps } = content;
  const subject = { kind: "timeline" as const, id: timeline };
  const problems: ProjectProblem[] = [];
  if (length - end > SHORT) {
    const fix = shorterEnd(state, timeline, end);
    problems.push(
      withId({
        source: "picture",
        severity: "warning",
        code: "tail-empty",
        params: {
          end: plainSeconds(end),
          length: plainSeconds(length),
          empty: plainSeconds(length - end),
        },
        subject,
        ...(fix && { fix }),
      }),
    );
  }
  for (const { from, to } of gaps.slice(0, MOST_GAPS)) {
    problems.push(
      withId({
        source: "picture",
        severity: "check",
        code: "gap-empty",
        params: { from: plainSeconds(from), to: plainSeconds(to) },
        subject,
      }),
    );
  }
  if (pictureEnd > 0 && Math.min(soundEnd, length) - pictureEnd > RINGS_OUT) {
    problems.push(
      withId({
        source: "picture",
        severity: "check",
        code: "sound-past-picture",
        params: {
          picture: plainSeconds(pictureEnd),
          sound: plainSeconds(Math.min(soundEnd, length)),
        },
        subject,
      }),
    );
  }
  return problems;
}
