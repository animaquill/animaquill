import {
  compare,
  divide,
  formatTime,
  multiply,
  parseTime,
  rational,
  subtract,
  type Rational,
} from "@animaquill/schema";
import { clipEnd, placedSections, projectFrameRate, type ProjectState } from "@animaquill/core";

/**
 * Times as AI reads and writes them. The project keeps them exact, so a frame at 30 a second can be
 * "131/15", which no model reads as a moment: results round to three decimals, "8.733". Given back,
 * such a time means the exact one it was rounded from (`exactTimes`), so that a clip put where
 * another ends touches it and a frame asked for is that frame.
 */

const MILLI = 1000n;
const HALF_MILLI = rational(1n, 2000n);

/**
 * A time in seconds, at most three decimals. An exact one is as short as it goes ("12.5"); a
 * rounded one has all three ("1.100"), which is how `exactTimes` tells it from one meant as it is.
 */
export function seconds(time: string | Rational): string {
  let value: Rational;
  if (typeof time === "string") {
    try {
      value = parseTime(time);
    } catch {
      return time;
    }
  } else value = time;
  const { n, d } = value;
  if ((n * MILLI) % d === 0n) return formatTime(value);
  const negative = n < 0n;
  const size = negative ? -n : n;
  const milli = (size * MILLI * 2n + d) / (d * 2n);
  const text = `${milli / MILLI}.${(milli % MILLI).toString().padStart(3, "0")}`;
  return negative && milli !== 0n ? `-${text}` : text;
}

/** The fields of the project format and of the parameters of tools that hold times, by name. */
export const TIME_KEYS: ReadonlySet<string> = new Set([
  "start",
  "end",
  "duration",
  "offset",
  "sourceEnd",
  "time",
  "times",
  "from",
  "to",
  "at",
  "by",
  "length",
  "downbeat",
  // Of the speed of a clip: `zero` and `until` in its `time`, and what clip.setSpeed answers.
  "zero",
  "until",
  "map",
]);

/** A time that three decimals may not give: a fraction, or more decimals. */
const LONG = /^-?\d+(?:\.\d{4,}|\/\d+)$/;
const ROUNDED = /^-?\d+\.\d{3}$/;

/** Every time in a value, by the names of its fields (`TIME_KEYS`), put through `change`. */
function mapTimes(value: unknown, change: (time: string) => string, isTime = false): unknown {
  if (typeof value === "string") return isTime ? change(value) : value;
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) {
    let same = true;
    const items = value.map((item: unknown) => {
      const mapped = mapTimes(item, change, isTime);
      if (mapped !== item) same = false;
      return mapped;
    });
    return same ? value : items;
  }
  let same = true;
  const fields = Object.entries(value).map(([key, item]) => {
    // A change of a version is a record of its own under the field: {value, base}.
    const mapped = mapTimes(
      item,
      change,
      TIME_KEYS.has(key) || (isTime && (key === "value" || key === "base")),
    );
    if (mapped !== item) same = false;
    return [key, mapped] as const;
  });
  return same ? value : Object.fromEntries(fields);
}

/** A value of the project as results show it: every time in it as `seconds` has it. */
export const shownTimes = (value: unknown): unknown =>
  mapTimes(value, (time) => (LONG.test(time) ? seconds(time) : time));

/** The moment in a link of the editor ("aq://time?timeline=main&t=131/15"), see `address.ts`. */
const LINK_TIME = /(\baq:\/\/[^\s)\]<>"]*?[?&]t=)(-?\d+(?:\/\d+|\.\d{4,}))/gi;

/** What people wrote as AI gets it: the moments of its links as `seconds` has them. */
export const shownLinks = (text: string): string =>
  text.replace(LINK_TIME, (_all, link: string, time: string) => link + seconds(time));

/** The times of a project that three decimals do not give exactly, by those three decimals. */
const roundedOf = new WeakMap<ProjectState, ReadonlyMap<string, readonly string[]>>();

function roundedTimes(state: ProjectState): ReadonlyMap<string, readonly string[]> {
  const known = roundedOf.get(state);
  if (known) return known;
  const found = new Map<string, string[]>();
  const keep = (time: string) => {
    if (!LONG.test(time)) return;
    const text = seconds(time);
    const exact = found.get(text) ?? [];
    if (!exact.includes(time)) exact.push(time);
    found.set(text, exact);
  };
  const keepAll = (value: unknown) =>
    mapTimes(value, (time) => {
      keep(time);
      return time;
    });
  for (const timeline of Object.values(state.timelines)) {
    keepAll([timeline.sections, timeline.markers, timeline.joins, timeline.clips]);
    for (const clip of Object.values(timeline.clips)) {
      try {
        keep(formatTime(clipEnd(clip)));
      } catch {
        // A clip whose times do not read: what checks the project says so.
      }
    }
    try {
      for (const { end } of placedSections(timeline)) keep(formatTime(end));
    } catch {
      // The same: the last section can end with such a clip.
    }
  }
  for (const asset of Object.values(state.assets ?? {})) keepAll(asset.info);
  roundedOf.set(state, found);
  return found;
}

/** The time a rounded one stands for: one the project has, else the frame there, else itself. */
function exactOf(state: ProjectState, time: string): string {
  const there = roundedTimes(state).get(time) ?? [];
  if (there.length === 1) return there[0] as string;
  const rate = parseTime(projectFrameRate(state.manifest));
  const given = parseTime(time);
  const frames = multiply(given, rate);
  const nearest = (frames.n * 2n + (frames.n < 0n ? -frames.d : frames.d)) / (frames.d * 2n);
  const frame = divide(rational(nearest), rate);
  const away = subtract(frame, given);
  const near = compare(rational(away.n < 0n ? -away.n : away.n, away.d), HALF_MILLI) <= 0;
  if (near) return formatTime(frame);
  return there[0] ?? time;
}

/**
 * Parameters with every rounded time in them, one of exactly three decimals, as the exact one it
 * stands for. The rest stays as it is.
 */
export function exactTimes<T>(state: ProjectState, args: T): T {
  return mapTimes(args, (time) => (ROUNDED.test(time) ? exactOf(state, time) : time)) as T;
}
