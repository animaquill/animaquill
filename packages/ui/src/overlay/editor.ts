import {
  invert,
  transformPoint,
  type ClipPropertyEdit,
  type Point,
  type ProjectStore,
} from "@animaquill/core";
import { trackClipId } from "../mixer/track-clip.ts";
import { spotAt, type TextSpot } from "../text/caret.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { GripRole } from "./extension.ts";
import type { Gesture, OverlayPointer } from "./gestures.ts";
import { trackBehind } from "./binds.ts";
import { pickAt, type Hit } from "./pick.ts";
import {
  OverlaySceneMaker,
  EMPTY,
  type OverlayScene,
  type OverlaySources,
  type OverlayView,
  type TextOnPicture,
} from "./scene-of.ts";

export { ROTATE_REACH } from "./clip-visual.ts";
export { SIDES, type GripLook, type GripRole, type Mark, type Side } from "./extension.ts";
export type {
  Body,
  Grip,
  OverlayMessages,
  OverlayScene,
  OverlaySources,
  TextOnPicture,
} from "./scene-of.ts";

export interface OverlaySnapshot {
  readonly scene: OverlayScene;
  /** What the pointer is over: a grip, or `body <clip>`. */
  readonly hovered: string | undefined;
  /** What is being dragged, in the same terms. */
  readonly dragging: string | undefined;
}

/** Moving less than this is a click, as on the timeline. */
const CLICK_REACH = 4;

const ON_THE_BOX: ReadonlySet<string> = new Set<GripRole>(["scale", "width", "anchor"]);

interface Drag {
  readonly start: OverlayPointer;
  readonly frame: number;
  /** What is grabbed, in the terms of `OverlaySnapshot`. */
  readonly what: string | undefined;
  readonly gesture: Gesture | undefined;
  /** What the gesture writes where it started, which is no change at all. */
  readonly unchanged: string;
  /** What letting go without moving does. */
  readonly click: (() => void) | undefined;
  moved: boolean;
  /** What it changes went away, and it stopped. */
  stopped: boolean;
  edits: readonly ClipPropertyEdit[];
}

/**
 * The layer over the picture of the preview, where people grab what they see: the box of the
 * selected clip with its handles, the path its keys make, and what code objects say can be grabbed.
 * The editor draws it and works out what the pointer is on, nothing of it gets into the compositor
 * or a scene, so it never ends up in a picture that gets exported. Like the timeline, this works
 * without the DOM: the component only passes on the pointer and draws what this says.
 */
export class OverlayEditor {
  readonly #sources: OverlaySources;
  readonly #maker: OverlaySceneMaker;
  readonly #emitter = new Emitter();
  #width = 0;
  #height = 0;
  #touch = false;
  #drag: Drag | undefined;
  #snapshot: OverlaySnapshot = { scene: EMPTY, hovered: undefined, dragging: undefined };
  /** What the scene was last worked out from, to tell when it has to be worked out again. */
  #inputs: readonly unknown[] = [];
  /** Clips something else points at now, such as a block in the chat under the pointer. */
  #pointed: ReadonlySet<string> = new Set();
  #stop: () => void;

  constructor(sources: OverlaySources) {
    this.#sources = sources;
    this.#maker = new OverlaySceneMaker(sources);
    const changed = () => this.#changed();
    const { session, timeline, properties, trials, quality, handles, registrations } = sources;
    const { ai, elements, textSizes, typing } = sources;
    let store: ProjectStore | undefined;
    let stopStore: (() => void) | undefined;
    const follow = () => {
      if (session.store === store) return;
      stopStore?.();
      store = session.store;
      stopStore = store?.subscribe(changed);
      changed();
    };
    const timelineChanged = () => {
      // Whatever was in somebody's hands is not where it was any more.
      const drag = this.#drag;
      if (drag && (timeline.getSnapshot().playing || timeline.shownFrame !== drag.frame))
        this.cancel();
      changed();
    };
    const stops = [
      session.subscribe(follow),
      timeline.subscribe(timelineChanged),
      timeline.subscribeView(timelineChanged),
      properties.subscribe(changed),
      trials.subscribe(changed),
      quality.subscribe(changed),
      handles.subscribe(changed),
      registrations.subscribe(changed),
      ...(ai ? [ai.subscribe(changed)] : []),
      ...(elements ? [elements.subscribe(changed)] : []),
      ...(textSizes ? [textSizes.subscribe(changed)] : []),
      ...(typing ? [typing.subscribe(changed)] : []),
    ];
    follow();
    this.#stop = () => {
      stopStore?.();
      for (const stop of stops) stop();
      handles.want(undefined);
      elements?.want(new Map());
    };
  }

  subscribe = this.#emitter.subscribe;

  getSnapshot = (): OverlaySnapshot => {
    this.#update();
    return this.#snapshot;
  };

  dispose(): void {
    this.cancel();
    this.#stop();
  }

  /** The size of the frame of the compositor, in CSS pixels. */
  setViewport(width: number, height: number): void {
    if (width === this.#width && height === this.#height) return;
    this.#width = width;
    this.#height = height;
    this.#changed();
  }

  /** Fingers get more room around handles. */
  setTouchInput(on: boolean): void {
    if (on === this.#touch) return;
    this.#touch = on;
    this.#changed();
  }

  /** Outlines clips that something else points at, as if selected; none again with an empty set. */
  point(clips: ReadonlySet<string>): void {
    if (clips.size === this.#pointed.size && [...clips].every((clip) => this.#pointed.has(clip)))
      return;
    this.#pointed = clips;
    this.#changed();
  }

  get isDragging(): boolean {
    return this.#drag !== undefined;
  }

  #changed(): void {
    this.#emitter.emit();
  }

  #set(changes: Partial<OverlaySnapshot>): void {
    const next = { ...this.#snapshot, ...changes };
    if (
      next.scene === this.#snapshot.scene &&
      next.hovered === this.#snapshot.hovered &&
      next.dragging === this.#snapshot.dragging
    ) {
      return;
    }
    this.#snapshot = next;
    this.#emitter.emit();
  }

  /* Pointer. */

  /** The cursor for a place, and what it is over. */
  hover(pointer: OverlayPointer): string {
    const hit = this.#hit(pointer, this.inAnchorRow);
    this.#set({ hovered: hit?.what });
    return hit?.cursor ?? "default";
  }

  leave(): void {
    this.#set({ hovered: undefined });
  }

  press(
    pointer: OverlayPointer,
    /** Whether people were in the row of the anchor until this press, which takes them out of it. */
    anchors = this.inAnchorRow,
  ): void {
    this.cancel();
    const { timeline } = this.#sources;
    const hit = this.#hit(pointer, anchors);
    const frame = timeline.shownFrame;
    if (!hit) {
      this.#drag = this.#newDrag(pointer, frame, undefined, undefined, () =>
        timeline.clearSelection(),
      );
      return;
    }
    if (hit.body && !hit.body.isTarget) {
      if (pointer.shift) {
        timeline.addToSelection(hit.body.clip);
        return;
      }
      timeline.selectOnly(hit.body.clip);
    }
    this.#drag = this.#newDrag(pointer, frame, hit.what, this.#beginOf(hit, pointer), undefined);
    this.#set({ dragging: hit.what });
  }

  #newDrag(
    start: OverlayPointer,
    frame: number,
    what: string | undefined,
    gesture: Gesture | undefined,
    click: (() => void) | undefined,
  ): Drag {
    const unchanged = JSON.stringify(gesture?.edits(start) ?? []);
    return {
      start,
      frame,
      what,
      gesture,
      unchanged,
      click,
      moved: false,
      stopped: false,
      edits: [],
    };
  }

  drag(pointer: OverlayPointer): void {
    const drag = this.#drag;
    if (!drag || drag.stopped) return;
    if (!drag.moved) {
      const distance = Math.hypot(pointer.x - drag.start.x, pointer.y - drag.start.y);
      if (distance < CLICK_REACH) return;
      drag.moved = true;
    }
    if (!drag.gesture) return;
    const edits = drag.gesture.edits(pointer);
    if (!edits) {
      this.#stopDrag(drag);
      return;
    }
    drag.edits = edits;
    this.#sources.properties.preview(edits, "picture");
  }

  /** What a drag changes went away: what it showed goes, and people hear why nothing happened. */
  #stopDrag(drag: Drag): void {
    drag.stopped = true;
    drag.edits = [];
    this.#sources.properties.cancel();
    this.#set({ dragging: undefined });
    this.#sources.messages.gone();
  }

  release(pointer: OverlayPointer): void {
    const drag = this.#drag;
    if (!drag) return;
    // What gets written is worked out from the properties as they are when it lets go.
    this.drag(pointer);
    this.#drag = undefined;
    this.#set({ dragging: undefined });
    const { properties } = this.#sources;
    if (drag.stopped) return;
    if (!drag.moved) {
      properties.cancel();
      drag.click?.();
      return;
    }
    // A drag that ends where it started leaves nothing to undo.
    if (drag.edits.length === 0 || JSON.stringify(drag.edits) === drag.unchanged) {
      properties.cancel();
    } else properties.commit(drag.edits);
  }

  /** Esc, the pointer going somewhere nobody can see, or the playhead moving away from it. */
  cancel(): void {
    if (!this.#drag) return;
    this.#drag = undefined;
    this.#sources.properties.cancel();
    this.#set({ dragging: undefined });
  }

  /** Whether people are in the row of the anchor right now, in the properties or the keyframes. */
  get inAnchorRow(): boolean {
    return this.#sources.properties.enteredProperties.some(({ spec }) =>
      /^transform\.anchor[XY]$/.test(spec.path),
    );
  }

  /**
   * A double click types into the text there, at the character under the pointer. On a handle that
   * gives a text its width it takes that width away again, so that the box goes by the text.
   */
  doubleClick(pointer: OverlayPointer): void {
    this.cancel();
    const { typing, properties } = this.#sources;
    const { body, grip } = this.#hit(pointer, this.inAnchorRow) ?? {};
    const clip = body?.clip ?? grip?.clip;
    const text = clip === undefined ? undefined : this.#maker.textOn(this.#view(), clip);
    if (!text) return;
    const width = grip?.role === "width" ? this.#widthOf(text.clip) : undefined;
    if (width !== undefined) {
      properties.commit([{ owner: { clip: width }, path: "transform.width", op: "clear" }]);
      return;
    }
    // Those on the box of a small text are all over it.
    if (grip && !ON_THE_BOX.has(grip.role)) return;
    const at = this.#spotOn(text, pointer);
    if (at) typing?.start(text.clip, { at });
  }

  /** What gives a text its width: itself, or its track where people change all of that. */
  #widthOf(clip: string): string | undefined {
    const path = "transform.width";
    const { model } = this.#sources.timeline;
    if (!model) return undefined;
    if (model.boxes.get(clip)?.clip.properties?.[path] !== undefined) return clip;
    const { captionScope } = this.#sources.timeline.getSnapshot();
    const track = trackBehind(model, clip, path, captionScope);
    const home = track === undefined ? undefined : model.state.tracks[track];
    return home?.kind === "caption" && home.properties?.[path] !== undefined
      ? trackClipId(home.id)
      : undefined;
  }

  /** The place in a text that is nearest to the pointer. */
  #spotOn({ layout, toScreen }: TextOnPicture, pointer: Point): TextSpot | undefined {
    const back = invert(toScreen);
    return back && spotAt(layout, transformPoint(back, pointer));
  }

  /** Whether there is anything to grab or to select under the pointer. */
  isOver(pointer: OverlayPointer): boolean {
    return this.#hit(pointer, false) !== undefined;
  }

  /** What is under the pointer, see `pickAt`. */
  #hit(pointer: OverlayPointer, anchors: boolean): Hit | undefined {
    return pickAt(this.getSnapshot().scene, pointer, {
      touch: this.#touch,
      anchors: anchors || pointer.alt,
    });
  }

  /** What dragging it from there does, if anything. */
  #beginOf({ grip, body }: Hit, pointer: OverlayPointer): Gesture | undefined {
    if (grip) return grip.begin(pointer);
    return body && this.#maker.moveGesture(this.#view(), body.clip, pointer);
  }

  #view(): OverlayView {
    return { width: this.#width, height: this.#height, pointed: this.#pointed };
  }

  /* What there is to see. */

  #update(): void {
    const { session, timeline, properties, trials, quality, handles, registrations, textSizes } =
      this.#sources;
    const { ai, elements, typing } = this.#sources;
    const { model } = timeline;
    const { selection, playing } = timeline.getSnapshot();
    const inputs = [
      session.store?.getState(),
      model,
      timeline.shownFrame,
      selection,
      playing,
      properties.getPreviewed(),
      trials.getSnapshot(),
      quality.getSnapshot().size,
      this.#width,
      this.#height,
      this.#touch,
      handles.getVersion(),
      registrations.getVersion(),
      textSizes?.getVersion(),
      this.#pointed,
      ai?.getSnapshot().marks,
      ai?.getSnapshot().quiet,
      elements?.getVersion(),
      typing?.getTyped(),
      typing?.getSnapshot()?.clip,
    ];
    if (
      inputs.length === this.#inputs.length &&
      inputs.every((input, index) => input === this.#inputs[index])
    ) {
      return;
    }
    this.#inputs = inputs;
    const scene = this.#maker.scene(this.#view());
    if (scene !== this.#snapshot.scene) this.#snapshot = { ...this.#snapshot, scene };
  }
}
