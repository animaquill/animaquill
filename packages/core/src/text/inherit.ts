import {
  ZERO,
  add,
  compare,
  divide,
  formatTime,
  multiply,
  parseTime,
  subtract,
  type Properties,
  type Transition,
} from "@animaquill/schema";
import { entryOf, type ClipState, type TrackState } from "../model.ts";
import { effectiveProperties, firstValue, type Version } from "../render-plan.ts";

/** How a text looks, and how it comes and goes, with what its track says for all that are on it. */
export interface Inherited {
  readonly properties: Properties;
  readonly enter?: Transition;
  readonly exit?: Transition;
}

type CaptionTrack = Extract<TrackState, { kind: "caption" }>;

/** The track whose look a clip goes by: a text on a track of captions. */
export const styledBy = (
  clip: Pick<ClipState, "source">,
  track: TrackState | undefined,
): CaptionTrack | undefined =>
  track?.kind === "caption" && clip.source.kind === "text" ? track : undefined;

const known = new WeakMap<
  ClipState,
  { readonly track: CaptionTrack; readonly properties: Properties; readonly result: Inherited }
>();

/**
 * How a clip looks where it is: what it says itself, and for the rest what its track says. Only
 * drawing goes by this, and `valueWithout` for what a value goes back to: everything that edits a
 * clip sees only what the clip says itself (`effectiveProperties`), so that the look of the track
 * never gets written into its captions by the way. The same clip and track give the same object.
 */
export function inherited(
  clip: ClipState,
  track: TrackState | undefined,
  version?: Version,
): Inherited {
  const properties = effectiveProperties(clip, version);
  const from = styledBy(clip, track);
  if (!from) {
    const { enter, exit } = clip;
    return { properties, ...(enter && { enter }), ...(exit && { exit }) };
  }
  const before = known.get(clip);
  if (before?.track === from && before.properties === properties) return before.result;
  const all = from.properties ? { ...trackLook(from.properties), ...properties } : properties;
  const result = { properties: all, ...edgesOf(clip, from, all) };
  known.set(clip, { track: from, properties, result });
  return result;
}

const plain = new WeakMap<Properties, Properties>();

/** What a track says, without keys: only a hand-written file has them, and the first one counts. */
function trackLook(properties: Properties): Properties {
  let look = plain.get(properties);
  if (!look) {
    look = Object.fromEntries(
      Object.entries(properties).flatMap(([path, value]) => {
        const first = firstValue(value);
        return first === undefined ? [] : [[path, first]];
      }),
    );
    plain.set(properties, look);
  }
  return look;
}

/**
 * How a caption comes and goes: its own way, or else that of its track. What the track gives has to
 * fit a short caption: both of them get shorter by the same share, and where the caption has one of
 * its own, the other one takes what that leaves.
 */
function edgesOf(
  clip: ClipState,
  track: CaptionTrack,
  properties: Properties,
): Pick<Inherited, "enter" | "exit"> {
  const given = (edge: "enter" | "exit") =>
    clip[edge] === undefined && firstValue(entryOf(properties, `text.${edge}`)) !== "none"
      ? track[edge]
      : undefined;
  const lengthOf = (one: Transition | undefined) => (one ? parseTime(one.duration) : ZERO);
  const enter = given("enter");
  const exit = given("exit");
  const wanted = add(lengthOf(enter), lengthOf(exit));
  const own = add(lengthOf(clip.enter), lengthOf(clip.exit));
  const room = subtract(parseTime(clip.duration), own);
  const fitted = (one: Transition | undefined): Transition | undefined => {
    if (!one || compare(wanted, room) <= 0) return one;
    if (compare(room, ZERO) <= 0) return undefined;
    const duration = divide(multiply(parseTime(one.duration), room), wanted);
    return { ...one, duration: formatTime(duration) };
  };
  const first = clip.enter ?? fitted(enter);
  const last = clip.exit ?? fitted(exit);
  return { ...(first && { enter: first }), ...(last && { exit: last }) };
}
