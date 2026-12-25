import type { ClipDescription, ClipPropertyEdit, ClipState, ProjectStore } from "@animaquill/core";
import type { ObjectDescriptor } from "@animaquill/schema";
import { inspectProperty } from "../properties/inspect.ts";
import type { TrialSession } from "../properties/trial.ts";
import type { PropertyWriter } from "../properties/writer.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { Emitter } from "../workbench/emitter.ts";

/** Something in the scene of a clip, such as a person that its code draws. */
export interface FocusedObject {
  readonly clip: string;
  /** What it is in the project: its properties are `<id>.…`. */
  readonly id: string;
  /** The properties that moving it changes, by direction. None where no handle moves all of it. */
  readonly place?: { readonly x: string | undefined; readonly y: string | undefined } | undefined;
}

export interface FocusSources {
  readonly session: { readonly store: ProjectStore | undefined };
  readonly timeline: TimelineEditor;
  readonly properties: PropertyWriter;
  readonly trials: Pick<TrialSession, "look" | "getSnapshot">;
  readonly describe: (clip: ClipState) => ClipDescription | undefined;
  /** Whether it does not show at the playhead, as far as is known. */
  readonly isAway: (object: FocusedObject) => boolean;
}

/**
 * What people selected in the scene of the selected clip, by a click on the picture or by dragging
 * it: that is what the keys are about then, and not all of the clip. That lasts until people select
 * anything else, and all of its clip is something else too: pressing that on the timeline ends it.
 * On a frame where it does not show, the keys are about all of the clip, as nobody could see what
 * they do, and about it again where it does.
 */
export class ObjectFocus {
  readonly #sources: FocusSources;
  readonly #emitter = new Emitter();
  readonly #stops: readonly (() => void)[];
  #object: FocusedObject | undefined;
  /** What was selected on the timeline then, which also changes without anybody picking a clip. */
  #selection: ReadonlySet<string> | undefined;

  constructor(sources: FocusSources) {
    this.#sources = sources;
    const drop = () => this.set(undefined);
    const { timeline } = sources;
    this.#stops = [timeline.subscribeChoices(drop), timeline.subscribePresses(drop)];
  }

  subscribe = this.#emitter.subscribe;

  dispose(): void {
    for (const stop of this.#stops) stop();
  }

  /** What the keys are about, if it is not all of the clip. The same until it changes. */
  getSnapshot = (): FocusedObject | undefined => (this.described ? this.#object : undefined);

  /** It with its properties, as its clip has it now. */
  get described(): ObjectDescriptor | undefined {
    const described = this.#describe();
    return described && this.#object && !this.#sources.isAway(this.#object) ? described : undefined;
  }

  /** What people selected, also where it does not show. Nothing while its scene has no such thing. */
  get picked(): FocusedObject | undefined {
    return this.#describe() ? this.#object : undefined;
  }

  #describe(): ObjectDescriptor | undefined {
    const { timeline, describe } = this.#sources;
    const object = this.#object;
    if (!object || timeline.getSnapshot().selection !== this.#selection) return undefined;
    const clip = timeline.model?.boxes.get(object.clip)?.clip;
    return clip && describe(clip)?.objects.find(({ id }) => id === object.id);
  }

  set(object: FocusedObject | undefined): void {
    const before = this.#object;
    if (!object && !before) return;
    this.#selection = this.#sources.timeline.getSnapshot().selection;
    const isSame =
      before?.clip === object?.clip &&
      before?.id === object?.id &&
      before?.place?.x === object?.place?.x &&
      before?.place?.y === object?.place?.y;
    if (isSame) return;
    this.#object = object;
    this.#emitter.emit();
  }

  /** Goes back to all of its clip. Says whether there was anything to go back from. */
  leave(): boolean {
    const had = this.getSnapshot() !== undefined;
    this.set(undefined);
    return had;
  }

  /**
   * Has it as its scene draws it by itself again, without what people or AI changed on it in this
   * clip: that is as far as something that code draws can be deleted here.
   */
  reset(): void {
    const edits = this.#resets();
    if (edits.length > 0) this.#sources.properties.commit(edits);
  }

  /** Whether there is anything to take back, and people may. */
  get canReset(): boolean {
    return this.#resets().length > 0;
  }

  #resets(): readonly ClipPropertyEdit[] {
    const { session, timeline, trials } = this.#sources;
    const { described } = this;
    const { model } = timeline;
    const state = session.store?.getState();
    const box = this.#object && model?.boxes.get(this.#object.clip);
    if (!described || !state || !model || !box) return [];
    const view = { look: trials.look, comparing: trials.getSnapshot().comparing };
    return described.properties.flatMap((spec): ClipPropertyEdit[] => {
      const now = inspectProperty(state, model, box, spec, timeline.shownFrame, view);
      if (now.blocked !== undefined || now.row.stored === undefined) return [];
      return [{ owner: { clip: box.id }, path: spec.path, op: "clear" }];
    });
  }
}
