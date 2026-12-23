import type { ClipDescription, ClipPropertyEdit, ClipState, ProjectStore } from "@animaquill/core";
import { BUILT_IN_PROPERTIES, type PropertySpec } from "@animaquill/schema";
import { trackClipId, withTrackClips } from "../mixer/track-clip.ts";
import {
  inspectProperty,
  writeEdit,
  type InspectedProperty,
  type TrialLook,
} from "../properties/inspect.ts";
import type { PreviewedValues, TrialSession } from "../properties/trial.ts";
import type { PropertyWriter } from "../properties/writer.ts";
import { textTarget } from "../text/actions.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { tidy } from "./numbers.ts";

/** Keys within this time of each other are one step to undo, in milliseconds. */
export const NUDGE_PAUSE = 1000;

export interface NudgeSources {
  readonly session: { readonly store: ProjectStore | undefined };
  readonly timeline: TimelineEditor;
  readonly properties: PropertyWriter;
  readonly trials: Pick<TrialSession, "look" | "getSnapshot">;
  readonly describe: (clip: ClipState) => ClipDescription | undefined;
}

const AXES = ["transform.x", "transform.y"].map(
  (path) => BUILT_IN_PROPERTIES[path] as PropertySpec,
) as [PropertySpec, PropertySpec];

/** Keys pressed one after the other, which are not written yet. */
interface Pending {
  readonly clips: readonly string[];
  /** The frame it is about, which is where values with keys get theirs. */
  frame: number;
  readonly by: [number, number];
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Moves what is selected on the picture with keys, by pixels of the project, each clip from where it
 * is. Like a drag it only shows at first, and is written as one step once the keys rest: `finish` has
 * to come before anything else that people do.
 */
export class PositionNudge {
  readonly #sources: NudgeSources;
  #pending: Pending | undefined;
  #look:
    | { readonly tried: TrialLook | undefined; readonly shown: PreviewedValues; look: TrialLook }
    | undefined;

  constructor(sources: NudgeSources) {
    this.#sources = sources;
  }

  press(x: number, y: number): void {
    const { timeline, properties } = this.#sources;
    // Stopping would end the recording of a voice, which goes along with the playhead.
    if (timeline.isRecording) return;
    const clips = this.#clips();
    let pending = this.#pending;
    if (
      pending &&
      (pending.frame !== timeline.shownFrame || pending.clips.join() !== clips.join())
    ) {
      this.finish();
      pending = undefined;
    }
    if (clips.length === 0 || (!pending && properties.heldObjects.length > 0)) return;
    // Where something is while it plays is not what people look at when they place it.
    if (timeline.getSnapshot().playing) timeline.pause();
    clearTimeout(pending?.timer);
    pending ??= { clips, frame: timeline.shownFrame, by: [0, 0], timer: 0 as never };
    pending.by[0] += x;
    pending.by[1] += y;
    pending.timer = setTimeout(() => this.finish(), NUDGE_PAUSE);
    this.#pending = pending;
    properties.preview(this.#edits(pending));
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

  /**
   * What is being tried with what the keys came to so far, for the numbers of the properties to go
   * along with the picture. The same one for as long as nothing changes.
   */
  lookOf(tried: TrialLook | undefined): TrialLook | undefined {
    if (!this.#pending) return tried;
    const shown = this.#sources.properties.getPreviewed();
    const last = this.#look;
    if (last && last.tried === tried && last.shown === shown) return last.look;
    const look: TrialLook = {
      apply: (clip) => {
        const own = tried?.apply(clip) ?? clip;
        const values = shown.get(clip.id);
        const places = AXES.flatMap(({ path }) => {
          const value = values?.get(path);
          return value === undefined ? [] : [[path, value] as const];
        });
        if (places.length === 0) return own;
        return { ...own, properties: { ...own.properties, ...Object.fromEntries(places) } };
      },
      holds: (clip, path) => tried?.holds(clip, path) === true,
      changedElsewhere: (clip, path) => tried?.changedElsewhere(clip, path) === true,
    };
    this.#look = { tried, shown, look };
    return look;
  }

  /** What is selected and has a place on the picture, but not on a locked track. */
  #clips(): readonly string[] {
    const { model, selection, track, captionScope } = this.#sources.timeline.getSnapshot();
    if (!model) return [];
    // Captions go together or one by one, as people chose in the properties.
    const texts = textTarget(model, selection, track, captionScope);
    const others = [...selection].filter((id) => {
      const clip = model.boxes.get(id)?.clip;
      if (!clip || clip.source.kind === "text") return false;
      if (model.rowOfClip.get(id)?.track.locked) return false;
      const objects = this.#sources.describe(clip)?.objects ?? [];
      return objects.some(({ properties }) => properties.some(({ path }) => path === AXES[0].path));
    });
    return [...others, ...texts.clips, ...texts.tracks.map(trackClipId)];
  }

  #edits({ clips, frame, by }: Pending): readonly ClipPropertyEdit[] {
    const { session, timeline, trials } = this.#sources;
    const state = session.store?.getState();
    if (!state || !timeline.model || (by[0] === 0 && by[1] === 0)) return [];
    const model = withTrackClips(timeline.model);
    const view = { look: trials.look, comparing: trials.getSnapshot().comparing };
    return clips.flatMap((clip) => {
      const box = model.boxes.get(clip);
      if (!box) return [];
      const axes = AXES.map((spec) => inspectProperty(state, model, box, spec, frame, view));
      return movedEdits(clip, axes, by);
    });
  }
}

/** Two directions are one place: a key of the one that moves brings one of the other, if it has any. */
function movedEdits(
  clip: string,
  axes: readonly InspectedProperty[],
  by: readonly number[],
): readonly ClipPropertyEdit[] {
  const moves = axes.some(({ row }, index) => by[index] !== 0 && row.animated);
  return axes.flatMap(({ row, time, blocked }, index) => {
    const go = by[index] ?? 0;
    if (blocked || typeof row.value !== "number") return [];
    if (go === 0 && !(moves && row.animated && row.keyTime === undefined)) return [];
    return [writeEdit(clip, row, time, go === 0 ? row.value : tidy(row.value + go, row.spec))];
  });
}
