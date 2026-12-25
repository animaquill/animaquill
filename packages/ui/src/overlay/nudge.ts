import type { ClipDescription, ClipPropertyEdit, ClipState, ProjectStore } from "@animaquill/core";
import { BUILT_IN_PROPERTIES, type PropertySpec } from "@animaquill/schema";
import { trackClipId, withTrackClips } from "../mixer/track-clip.ts";
import { inspectProperty, writeEdit, type InspectedProperty } from "../properties/inspect.ts";
import type { TrialSession } from "../properties/trial.ts";
import type { PropertyWriter } from "../properties/writer.ts";
import { textTarget } from "../text/actions.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { TimelineModel } from "../timeline/model.ts";
import type { FocusedObject } from "./focus.ts";
import { tidy } from "./numbers.ts";

/** Keys within this time of each other are one step to undo, in milliseconds. */
export const NUDGE_PAUSE = 1000;

export interface NudgeSources {
  readonly session: { readonly store: ProjectStore | undefined };
  readonly timeline: TimelineEditor;
  readonly properties: PropertyWriter;
  readonly trials: Pick<TrialSession, "look" | "getSnapshot">;
  readonly describe: (clip: ClipState) => ClipDescription | undefined;
  /** What is selected in the scene of the selected clip: that goes then, not all of the clip. */
  readonly focused: () => FocusedObject | undefined;
}

/** The property for each direction. A scene can have something that only goes one way. */
type Axes = readonly [x: PropertySpec | undefined, y: PropertySpec | undefined];

const [X, Y] = ["transform.x", "transform.y"].map(
  (path) => BUILT_IN_PROPERTIES[path] as PropertySpec,
) as [PropertySpec, PropertySpec];

/** What keys move: a clip, or something in its scene. */
interface Moved {
  readonly clip: string;
  readonly axes: Axes;
}

const keyOf = (moved: readonly Moved[]): string =>
  moved.map(({ clip, axes }) => [clip, ...axes.map((spec) => spec?.path)].join(" ")).join();

/** Keys pressed one after the other, which are not written yet. */
interface Pending {
  readonly moved: readonly Moved[];
  /** The frame it is about, which is where values with keys get theirs. */
  frame: number;
  readonly by: [number, number];
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Moves what is selected on the picture with keys, each clip from where it is: by pixels of the
 * project, or of its scene for something in there. Like a drag it only shows at first, and is
 * written as one step once the keys rest: `finish` has to come before anything else that people do.
 */
export class PositionNudge {
  readonly #sources: NudgeSources;
  #pending: Pending | undefined;

  constructor(sources: NudgeSources) {
    this.#sources = sources;
  }

  press(x: number, y: number): void {
    const { timeline, properties } = this.#sources;
    // Stopping would end the recording of a voice, which goes along with the playhead.
    if (timeline.isRecording) return;
    const moved = this.#moved();
    let pending = this.#pending;
    if (
      pending &&
      (pending.frame !== timeline.shownFrame || keyOf(pending.moved) !== keyOf(moved))
    ) {
      this.finish();
      pending = undefined;
    }
    if (moved.length === 0 || (!pending && properties.heldObjects.length > 0)) return;
    // Where something is while it plays is not what people look at when they place it.
    if (timeline.getSnapshot().playing) timeline.pause();
    clearTimeout(pending?.timer);
    pending ??= { moved, frame: timeline.shownFrame, by: [0, 0], timer: 0 as never };
    pending.by[0] += x;
    pending.by[1] += y;
    pending.timer = setTimeout(() => this.finish(), NUDGE_PAUSE);
    this.#pending = pending;
    properties.preview(this.#edits(pending), "picture");
    // Values with keys take the playhead to their clip.
    pending.frame = timeline.shownFrame;
  }

  /** Writes what the keys came to so far. */
  finish(): void {
    const pending = this.#pending;
    if (!pending) return;
    clearTimeout(pending.timer);
    this.#pending = undefined;
    const edits = this.#edits(pending);
    if (edits.length > 0) this.#sources.properties.commit(edits);
    else this.#sources.properties.cancel();
  }

  /** What is selected and has a place on the picture, but not on a locked track. */
  #moved(): readonly Moved[] {
    const { model, selection, track, captionScope } = this.#sources.timeline.getSnapshot();
    if (!model) return [];
    const focused = this.#sources.focused();
    if (focused) return this.#movedInside(model, focused);
    // Captions go together or one by one, as people chose in the properties.
    const texts = textTarget(model, selection, track, captionScope);
    const others = [...selection].filter((id) => {
      const clip = model.boxes.get(id)?.clip;
      if (!clip || clip.source.kind === "text") return false;
      if (model.rowOfClip.get(id)?.track.locked) return false;
      const objects = this.#sources.describe(clip)?.objects ?? [];
      return objects.some(({ properties }) => properties.some(({ path }) => path === X.path));
    });
    const clips = [...others, ...texts.clips, ...texts.tracks.map(trackClipId)];
    return clips.map((clip) => ({ clip, axes: [X, Y] }));
  }

  /** Something in a scene. Nothing where nothing moves it: its clip does not go instead. */
  #movedInside(model: TimelineModel, { clip, id, place }: FocusedObject): readonly Moved[] {
    const box = model.boxes.get(clip);
    const object = box && this.#sources.describe(box.clip)?.objects.find((one) => one.id === id);
    const specOf = (path: string | undefined) =>
      path === undefined ? undefined : object?.properties.find((spec) => spec.path === path);
    const axes: Axes = [specOf(place?.x), specOf(place?.y)];
    return axes.some((spec) => spec !== undefined) ? [{ clip, axes }] : [];
  }

  #edits({ moved, frame, by }: Pending): readonly ClipPropertyEdit[] {
    const { session, timeline, trials } = this.#sources;
    const state = session.store?.getState();
    if (!state || !timeline.model || (by[0] === 0 && by[1] === 0)) return [];
    const model = withTrackClips(timeline.model);
    const view = { look: trials.look, comparing: trials.getSnapshot().comparing };
    return moved.flatMap(({ clip, axes }) => {
      const box = model.boxes.get(clip);
      if (!box) return [];
      const now = axes.map((spec) => spec && inspectProperty(state, model, box, spec, frame, view));
      return movedEdits(clip, now, by);
    });
  }
}

/** Two directions are one place: a key of the one that moves brings one of the other, if it has any. */
function movedEdits(
  clip: string,
  axes: readonly (InspectedProperty | undefined)[],
  by: readonly number[],
): readonly ClipPropertyEdit[] {
  const moves = axes.some((axis, index) => by[index] !== 0 && axis?.row.animated === true);
  return axes.flatMap((axis, index) => {
    const go = by[index] ?? 0;
    if (!axis) return [];
    const { row, time, blocked } = axis;
    if (blocked || typeof row.value !== "number") return [];
    if (go === 0 && !(moves && row.animated && row.keyTime === undefined)) return [];
    return [writeEdit(clip, row, time, go === 0 ? row.value : tidy(row.value + go, row.spec))];
  });
}
