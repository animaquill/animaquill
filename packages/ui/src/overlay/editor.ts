import {
  invert,
  isInside,
  showsAt,
  transformPoint,
  type ClipPropertyEdit,
  type Point,
  type ProjectStore,
  type Rect,
} from "@animaquill/core";
import { WATCHDOG_RULES } from "@animaquill/scene";
import { trackClipId } from "../mixer/track-clip.ts";
import { spotAt, type TextSpot } from "../text/caret.ts";
import { frameSeconds } from "../timeline/frames.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { GripRole } from "./extension.ts";
import type { Gesture, OverlayPointer } from "./gestures.ts";
import { trackBehind } from "./binds.ts";
import { ObjectFocus, type FocusedObject } from "./focus.ts";
import { caughtIn, frameBetween, touches, type Caught } from "./marquee.ts";
import {
  clipsToAsk,
  elementOf,
  insteadOf,
  isUnsure,
  pickAt,
  pickInside,
  startsMarquee,
  wholeHit,
  type Hit,
} from "./pick.ts";
import {
  OverlaySceneMaker,
  EMPTY,
  type OverlayScene,
  type OverlaySources,
  type OverlayView,
  type SceneElement,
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

/** A frame that people drag over the picture, to select what it touches. */
export interface Marquee {
  readonly frame: Rect;
  /** Whether what is selected stays so. */
  readonly adds: boolean;
  /** What it touches, with what to draw around that. Nothing is selected before they let go. */
  readonly caught: readonly { readonly clip: string; readonly corners: readonly Point[] }[];
}

export interface OverlaySnapshot {
  readonly scene: OverlayScene;
  /**
   * What the pointer is over: a grip, or `body <clip>`, or `element <clip> <id>` where that is
   * something in the scene of the clip that it can move.
   */
  readonly hovered: string | undefined;
  /** What is being dragged, in the same terms. */
  readonly dragging: string | undefined;
  readonly marquee?: Marquee | undefined;
}

/** Moving less than this is a click, as on the timeline. */
const CLICK_REACH = 4;

/** How long a click or a drag waits for what the scenes there have not said yet, see `Late`. */
const ANSWER_WAIT_MS = 500;
/** How many times more that is for a drag while a scene there is opening: as long as it may take. */
const OPENING_WAITS = WATCHDOG_RULES.limitMs.loading / ANSWER_WAIT_MS;

const ON_THE_BOX: ReadonlySet<string> = new Set<GripRole>(["scale", "width", "anchor"]);

interface Drag {
  readonly start: OverlayPointer;
  readonly frame: number;
  /** What is grabbed, in the terms of `OverlaySnapshot`. */
  what: string | undefined;
  gesture: Gesture | undefined;
  /** What the gesture writes where it started, which is no change at all. */
  unchanged: string;
  /**
   * The clip that is grabbed by nothing in particular. Its scene may not have said by then what is in
   * it, as with a finger, that is over nothing before it comes down: it counts once the drag begins.
   */
  readonly inside: string | undefined;
  /**
   * It draws a frame to select with, see `startsMarquee`: from `start` to here once it has moved.
   * Whether it adds to what is selected is up to how it began.
   */
  readonly area?: { readonly adds: boolean; to?: OverlayPointer };
  /** What letting go without moving does. */
  readonly click: (() => void) | undefined;
  /**
   * What the press takes hold of is worked out once it moves or lets go, as the scene in front had
   * not said yet whether it is clear there.
   */
  readonly waits?: true;
  /** Where the pointer is while a drag that has begun waits for the scenes there, see `#holdsBack`. */
  held?: OverlayPointer;
  moved: boolean;
  /** What it changes went away, and it stopped. */
  stopped: boolean;
  edits: readonly ClipPropertyEdit[];
}

/**
 * A click that was over before the scenes there had said whether they are clear at that place, as a
 * quick tap is, or one right after the playhead moved: it counts once they have, or after a while by
 * what is known then. So does a drag that was over before they had said what is there.
 */
interface Late {
  /** As it was let go: `held` is where a drag ended, and a click has none. */
  readonly drag: Drag;
  /** It counts until people go on to something else, see `#doing`. */
  readonly doing: readonly unknown[];
  /** The clips that are asked for it, wherever the pointer goes meanwhile. */
  readonly clips: readonly string[];
}

const unchangedOf = (gesture: Gesture | undefined, start: OverlayPointer): string =>
  JSON.stringify(gesture?.edits(start) ?? []);

/**
 * The layer over the picture of the preview, where people grab what they see: the box of the
 * selected clip with its handles, the path its keys make, and what code objects say can be grabbed.
 * The editor draws it and works out what the pointer is on, nothing of it gets into the compositor
 * or a scene, so it never ends up in a picture that gets exported. Like the timeline, this works
 * without the DOM: the component only passes on the pointer and draws what this says.
 */
export class OverlayEditor {
  /** What is selected in the scene of the selected clip. */
  readonly focus: ObjectFocus;
  readonly #sources: OverlaySources;
  readonly #maker: OverlaySceneMaker;
  readonly #emitter = new Emitter();
  #width = 0;
  #height = 0;
  #touch = false;
  /** What is selected in a scene, if it is away, see `OverlayScene.isFocusAway`. */
  #away: FocusedObject | undefined;
  #drag: Drag | undefined;
  #snapshot: OverlaySnapshot = { scene: EMPTY, hovered: undefined, dragging: undefined };
  /** What the scene was last worked out from, to tell when it has to be worked out again. */
  #inputs: readonly unknown[] = [];
  /** Clips something else points at now, such as a block in the chat under the pointer. */
  #pointed: ReadonlySet<string> = new Set();
  /** Where the pointer is while nothing is held, and what is under it, see `OverlayView.over`. */
  #pointer: OverlayPointer | undefined;
  #over: readonly string[] = [];
  #late: Late | undefined;
  /** Ends the wait of what is held, or was let go, for the scenes there. */
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** The clip the last click went from to what is over it, and the same of the click before that. */
  #left: string | undefined;
  #leftBefore: string | undefined;
  #stop: () => void;

  constructor(sources: OverlaySources) {
    this.#sources = sources;
    this.#maker = new OverlaySceneMaker(sources);
    this.focus = new ObjectFocus({ ...sources, isAway: (object) => this.#isAway(object) });
    const changed = () => this.#changed();
    const { session, timeline, properties, trials, quality, handles, registrations } = sources;
    const { ai, elements, preview, textSizes, typing } = sources;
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
      const { playing } = timeline.getSnapshot();
      if (drag && (playing || timeline.shownFrame !== drag.frame)) this.cancel();
      changed();
    };
    const answered = () => {
      changed();
      this.#settle();
      this.#goOn();
    };
    const stops = [
      session.subscribe(follow),
      timeline.subscribe(timelineChanged),
      timeline.subscribeView(timelineChanged),
      this.focus.subscribe(changed),
      properties.subscribe(changed),
      trials.subscribe(changed),
      quality.subscribe(changed),
      handles.subscribe(answered),
      registrations.subscribe(answered),
      ...(ai ? [ai.subscribe(changed)] : []),
      ...(elements ? [elements.subscribe(changed)] : []),
      ...(preview ? [preview.subscribe(changed)] : []),
      ...(textSizes ? [textSizes.subscribe(changed)] : []),
      ...(typing ? [typing.subscribe(changed)] : []),
    ];
    follow();
    this.#stop = () => {
      stopStore?.();
      for (const stop of stops) stop();
      handles.want([]);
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
    this.#dropLate();
    this.#stop();
    this.focus.dispose();
  }

  /** The size of the frame of the compositor, in CSS pixels. */
  setViewport(width: number, height: number): void {
    if (width === this.#width && height === this.#height) return;
    this.#dropLate();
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
    if (!this.#waiting) this.#dropLate();
    this.#emitter.emit();
  }

  /**
   * What people are at: where they look, what is selected, and what they changed last or change now.
   * What AI does meanwhile is not among it.
   */
  #doing(): readonly unknown[] {
    const { session, timeline, properties } = this.#sources;
    const { playing, selection } = timeline.getSnapshot();
    const { lastStep } = session.store ?? {};
    return [playing, timeline.shownFrame, selection, lastStep, properties.getPreviewed()];
  }

  /**
   * What was let go and still waits, unless people have gone on to something else since. Asked for
   * each time, as the project tells of a change before that counts as the last one.
   */
  get #waiting(): Late | undefined {
    const late = this.#late;
    return late && this.#doing().every((one, index) => one === late.doing[index])
      ? late
      : undefined;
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
    this.#pointer = pointer;
    this.#lookInto(clipsToAsk(this.getSnapshot().scene, pointer));
    // With what those have said before, when they were asked last.
    const hit = this.#hit(pointer, this.inAnchorRow);
    this.#set({ hovered: hit?.what });
    return hit?.cursor ?? "default";
  }

  leave(): void {
    this.#pointer = undefined;
    this.#lookInto([]);
    this.#set({ hovered: undefined });
  }

  /** The scenes of these clips say what is in them before anybody presses there. */
  #lookInto(clips: readonly string[]): void {
    if (this.#asks(clips)) this.#changed();
  }

  /** Whether these are other clips than before. */
  #asks(clips: readonly string[]): boolean {
    const was = this.#over;
    if (clips.length === was.length && clips.every((clip, index) => clip === was[index]))
      return false;
    this.#over = clips;
    return true;
  }

  press(
    pointer: OverlayPointer,
    /** Whether people were in the row of the anchor until this press, which takes them out of it. */
    anchors = this.inAnchorRow,
  ): void {
    this.cancel();
    this.#dropLate();
    this.#leftBefore = this.#left;
    this.#left = undefined;
    // Wherever a mouse was left, this is what counts from now on, and a finger rests nowhere after.
    if (this.#pointer) this.#pointer = this.#touch ? undefined : pointer;
    if (this.#touch) this.#set({ hovered: undefined });
    // A finger is over nothing before it comes down.
    this.#lookInto(clipsToAsk(this.getSnapshot().scene, pointer));
    const { scene } = this.getSnapshot();
    const hit = this.#hit(pointer, anchors);
    if (isUnsure(scene, pointer, hit, this.#touch)) {
      const { shownFrame } = this.#sources.timeline;
      const drag = this.#newDrag(pointer, shownFrame, undefined, undefined, undefined);
      this.#drag = { ...drag, waits: true };
      return;
    }
    this.#take(pointer, hit);
  }

  /** Takes hold of what is under the pointer. */
  #take(pointer: OverlayPointer, hit: Hit | undefined): void {
    const { timeline } = this.#sources;
    const frame = timeline.shownFrame;
    const { selection, playing } = timeline.getSnapshot();
    const adds = this.#adds(pointer);
    // There is nothing to press while it plays, and what is selected stays for when it stops.
    if (!hit && playing) return;
    const { body } = hit ?? {};
    if (!hit || startsMarquee(this.getSnapshot().scene, hit)) {
      // It is selected once people let go: until then this may be a frame around other things.
      const click = () => {
        if (body) this.#clickOn(body, pointer, { adds, before: selection, element: undefined });
        else this.#clickBeside(adds);
      };
      const drag = this.#newDrag(pointer, frame, undefined, undefined, click, body?.clip);
      this.#drag = { ...drag, area: { adds } };
      return;
    }
    const pressed = elementOf(this.getSnapshot().scene, hit.what);
    if (body && !body.isReady) {
      if (!adds) timeline.selectOnly(body.clip);
      else if (!selection.has(body.clip)) timeline.addToSelection(body.clip);
    }
    // One of several goes with the others as a whole, whatever in its scene it is that was pressed.
    const isWhole = body !== undefined && body.clip !== this.getSnapshot().scene.target?.clip;
    const held = isWhole ? wholeHit(body, true) : hit;
    const element = isWhole ? undefined : pressed;
    const inside = isWhole || element ? undefined : body?.clip;
    const click = () => {
      if (body) this.#clickOn(body, pointer, { adds, before: selection, element });
      // A handle is part of the clip that has it, which is selected.
      else if (adds && hit.grip?.clip !== undefined) timeline.removeFromSelection(hit.grip.clip);
      else if (element) this.#show(element);
    };
    const gesture = this.#beginOf(held, pointer);
    this.focusOn(element);
    this.#drag = this.#newDrag(pointer, frame, held.what, gesture, click, inside);
    this.#set({ dragging: held.what });
  }

  /** Whether what is selected stays so: with Shift, or the switch for fingers on the timeline. */
  #adds({ shift }: OverlayPointer): boolean {
    return shift || this.#sources.timeline.getSnapshot().multiSelecting;
  }

  /** A click where there is nothing. One that was to add something, and missed, changes nothing. */
  #clickBeside(adds: boolean): void {
    if (!adds) this.#sources.timeline.clearSelection();
  }

  /** What letting go of a clip without moving does. */
  #clickOn(
    { clip: pressed, isReady }: Required<Hit>["body"],
    pointer: OverlayPointer,
    press: {
      readonly adds: boolean;
      /** What was selected before the press. */
      readonly before: ReadonlySet<string>;
      readonly element: SceneElement | undefined;
    },
  ): void {
    const { timeline } = this.#sources;
    // By what is known now, which with a finger is more than as it came down.
    const over = isReady
      ? insteadOf(this.getSnapshot().scene, pressed, pointer, this.#touch)
      : undefined;
    const clip = over ?? pressed;
    if (press.adds && press.before.has(clip)) {
      timeline.removeFromSelection(clip);
      return;
    }
    if (press.adds) {
      if (!timeline.getSnapshot().selection.has(clip)) timeline.addToSelection(clip);
    } else {
      if (over !== undefined) this.#left = pressed;
      if (this.getSnapshot().scene.target?.clip !== clip) timeline.selectOnly(clip);
    }
    // Nothing of its scene where it is one of several now.
    const element =
      over === undefined && press.element ? press.element : this.#elementInside(clip, pointer);
    this.focusOn(element);
    if (element) this.#show(element);
  }

  #show({ clip, id }: SceneElement): void {
    this.#sources.show?.(clip, id);
  }

  /**
   * Selects something in the scene of the selected clip, or with nothing all of that clip. What has
   * no frame is not selected: nobody could see that the keys are about it.
   */
  focusOn(element: SceneElement | undefined): void {
    if (!element || element.corners.length === 0) this.focus.set(undefined);
    else this.focus.set({ clip: element.clip, id: element.id, place: element.place });
  }

  /** What is selected in a scene, with what moves it on this frame, as far as that is known. */
  get focused(): FocusedObject | undefined {
    const object = this.focus.getSnapshot();
    if (!object) return undefined;
    const now = this.getSnapshot().scene.focused;
    return now ? { ...object, place: now.place } : object;
  }

  /** Whether something in the scene of a clip does not show at the playhead, as far as is known. */
  #isAway({ clip }: FocusedObject): boolean {
    const { timeline } = this.#sources;
    const { model } = timeline;
    const box = model?.boxes.get(clip);
    // This is also known while it plays, when no scene says who is on the picture.
    if (model && box && !showsAt(box, frameSeconds(timeline.shownFrame, model.rate))) return true;
    return this.getSnapshot().scene.isFocusAway === true;
  }

  #elementInside(clip: string | undefined, pointer: OverlayPointer): SceneElement | undefined {
    if (clip === undefined) return undefined;
    const { scene } = this.getSnapshot();
    return elementOf(scene, pickInside(scene, clip, pointer)?.what);
  }

  /** What is in the clip where the drag began, by what its scene has said until now. */
  #takeInside(drag: Drag): void {
    if (drag.inside === undefined) return;
    const hit = pickInside(this.getSnapshot().scene, drag.inside, drag.start);
    const gesture = hit?.grip?.begin(drag.start);
    if (!hit || !gesture) return;
    drag.what = hit.what;
    drag.gesture = gesture;
    drag.unchanged = unchangedOf(gesture, drag.start);
    this.focusOn(elementOf(this.getSnapshot().scene, hit.what));
    this.#set({ dragging: hit.what });
  }

  #newDrag(
    start: OverlayPointer,
    frame: number,
    what: string | undefined,
    gesture: Gesture | undefined,
    click: (() => void) | undefined,
    inside?: string,
  ): Drag {
    return {
      start,
      frame,
      what,
      gesture,
      unchanged: unchangedOf(gesture, start),
      click,
      inside,
      moved: false,
      stopped: false,
      edits: [],
    };
  }

  /** What is held, now that it has to be known: by what the scenes there have said since the press. */
  #decided(): Drag | undefined {
    const { waits, start } = this.#drag ?? {};
    if (waits && start) {
      this.#drag = undefined;
      this.#take(start, this.#hitSince(start));
    }
    return this.#drag;
  }

  /**
   * What a drag that begins now holds. Where it was to draw a frame, the scene there can have said
   * since that there is something of it to take hold of.
   */
  #begun(): Drag | undefined {
    const drag = this.#decided();
    if (!drag?.area || drag.moved || drag.inside === undefined) return drag;
    const hit = this.#hitSince(drag.start);
    if (hit && !startsMarquee(this.getSnapshot().scene, hit)) {
      this.#drag = undefined;
      this.#take(drag.start, hit);
    }
    return this.#drag;
  }

  drag(pointer: OverlayPointer): void {
    const drag = this.#drag;
    if (!drag || drag.stopped) return;
    if (!drag.moved) {
      const distance = Math.hypot(pointer.x - drag.start.x, pointer.y - drag.start.y);
      if (distance < CLICK_REACH && !drag.held) return;
      if (this.#holdsBack(drag, pointer)) return;
    }
    this.#moveTo(pointer);
  }

  /**
   * Whether a drag that begins waits for the scenes there, as nobody knows yet what it takes hold of:
   * a finger moves before they can have said it, and so may a mouse right after the playhead did. It
   * goes on from where the pointer is once they have, or after a while by what is known then.
   */
  #holdsBack(drag: Drag, to: OverlayPointer): boolean {
    if (!this.#isUnknown(drag)) return false;
    const { held } = drag;
    drag.held = to;
    if (!held) this.#wait(drag, () => this.#moveTo(drag.held ?? to));
    return true;
  }

  /**
   * Goes on after a while without an answer. Not with a drag while a scene there is still opening,
   * as after AI changed its code: all of the clip would go along instead of what people took hold
   * of. Once it is there, it has as long as any other one.
   */
  #wait(drag: Drag, goOn: () => void, left = OPENING_WAITS): void {
    const isOpening = () =>
      drag.held !== undefined &&
      this.getSnapshot().scene.bodies.some(
        (body) => body.isOpening && isInside(body.corners, drag.start),
      );
    const wasOpening = isOpening();
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (left > 0 && (wasOpening || isOpening())) this.#wait(drag, goOn, left - 1);
      else goOn();
    }, ANSWER_WAIT_MS);
  }

  /** The drag that waits goes on, if it is known by now what it takes hold of. */
  #goOn(): void {
    const { held, moved } = this.#drag ?? {};
    if (held && !moved) this.drag(held);
  }

  /**
   * Whether nobody knows yet what a press took hold of, as a scene there still has to say whether it
   * is clear, or what is in it. The same of what a frame touches.
   */
  #isUnknown(drag: Drag): boolean {
    const { start, waits, inside } = drag;
    if (drag.moved) return this.#caughtBy(drag)?.isUnsure === true;
    if (!waits) return this.#isSilent(inside);
    const { scene } = this.getSnapshot();
    const hit = this.#hitSince(start);
    if (isUnsure(scene, start, hit, this.#touch)) return true;
    // One of several goes as a whole, whatever is in its scene.
    if (hit?.grip || (hit?.body?.isReady && !scene.target)) return false;
    return this.#isSilent(hit?.body?.clip);
  }

  /**
   * What a press that waited was on. Never a handle: one that shows since was not there to be seen
   * when the press began, or it would not have waited.
   */
  #hitSince(pointer: OverlayPointer): Hit | undefined {
    return this.#hit(pointer, false, { ...this.getSnapshot().scene, grips: [] });
  }

  /** Whether this clip has a scene of which nobody can tell yet where the things in it are. */
  #isSilent(clip: string | undefined): boolean {
    if (clip === undefined) return false;
    const { bodies } = this.getSnapshot().scene;
    return bodies.some((body) => body.clip === clip && body.isSilent === true);
  }

  /** Takes what is held to where the pointer is, by what is known now. */
  #moveTo(pointer: OverlayPointer): void {
    clearTimeout(this.#timer);
    const drag = this.#begun();
    if (!drag) return;
    if (!drag.moved) {
      drag.moved = true;
      if (!drag.area) this.#takeInside(drag);
    }
    if (drag.area) {
      drag.area.to = pointer;
      this.#asks(this.#scenesIn(frameBetween(drag.start, pointer)));
      this.#changed();
      return;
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

  /**
   * The scenes that a frame may touch, which have to say what they have there. All of them stay asked
   * that it came by, as people go back and forth with it.
   */
  #scenesIn(frame: Rect): readonly string[] {
    const { bodies } = this.getSnapshot().scene;
    const asked = bodies.filter(
      ({ clip, corners, isScene, isUnseen }) =>
        this.#over.includes(clip) || (isScene && !isUnseen && touches(corners, frame)),
    );
    return asked.map(({ clip }) => clip);
  }

  /** What the frame that people drag touches, by what is known now. */
  #caughtBy({ start, area }: Drag, anyway = false): Caught | undefined {
    if (!area?.to) return undefined;
    return caughtIn(this.getSnapshot().scene, frameBetween(start, area.to), anyway);
  }

  /** Selects what a frame touched. One that touched nothing selects nothing, as a click there does. */
  #selectCaught(clips: readonly string[], adds: boolean): void {
    const { timeline } = this.#sources;
    const { selection } = timeline.getSnapshot();
    if (!adds && clips.length === 0) timeline.clearSelection();
    // One that has nothing to add leaves everything as it is, also who is selected in a scene.
    else if (!adds || clips.some((clip) => !selection.has(clip))) {
      timeline.selectClips(adds ? [...selection, ...clips] : clips);
    }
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
    if (!this.#drag) return;
    if (this.#pointer) this.#pointer = pointer;
    // What gets written is worked out from the properties as they are when it lets go.
    this.drag(pointer);
    if (!this.#postpone()) this.#letGo();
  }

  /** What is held stays where it is now, or it was a click. */
  #letGo(): void {
    const drag = this.#decided();
    // By what is asked now, which it no longer is once nothing is held.
    const caught = drag && this.#caughtBy(drag, true);
    this.#drag = undefined;
    this.#set({ dragging: undefined });
    if (!drag || drag.stopped) return;
    if (drag.area && caught) {
      this.#selectCaught(
        caught.bodies.map(({ clip }) => clip),
        drag.area.adds,
      );
      this.#rest();
      return;
    }
    const { properties } = this.#sources;
    if (!drag.moved) {
      this.#click(drag);
      return;
    }
    // A drag that ends where it started leaves nothing to undo.
    if (drag.edits.length === 0 || JSON.stringify(drag.edits) === drag.unchanged) {
      properties.cancel();
    } else properties.commit(drag.edits);
  }

  /** What letting go without moving does. */
  #click(drag: Drag): void {
    this.#sources.properties.cancel();
    drag.click?.();
  }

  /** Whether what is let go waits for an answer, as nobody knows yet what it was on. */
  #postpone(): boolean {
    const drag = this.#drag;
    if (!drag || !this.#isUnknown(drag)) return false;
    const clips = this.#over;
    this.#drag = undefined;
    this.#set({ dragging: undefined });
    if (!drag.held && !drag.moved) {
      // A click where nothing shows takes the selection away at once, whatever they say of it later,
      // and one on a background selects that. What of it was clicked can come after.
      if (drag.area) drag.click?.();
      else if (!this.#hitSince(drag.start)) this.#clickBeside(this.#adds(drag.start));
    }
    this.#late = { drag, doing: this.#doing(), clips };
    this.#wait(drag, () => this.#settle(true));
    // A frame goes as people let go of it.
    if (drag.moved) this.#changed();
    return true;
  }

  /** Nothing is held any more: a finger is over nothing then, and no scene has to say anything. */
  #rest(): void {
    if (!this.#pointer) this.#asks([]);
    this.#changed();
  }

  /** The click or the drag that waited counts, if it is known by now what it was on, or `anyway`. */
  #settle(anyway = false): void {
    const { drag } = this.#waiting ?? {};
    if (drag) {
      if (!anyway && this.#isUnknown(drag)) return;
      this.#drag = drag;
      if (drag.held && !drag.moved) {
        this.#moveTo(drag.held);
        // A frame only touches things from here on, and their scenes get to say what they have there.
        if (this.#drag?.area && this.#postpone()) return;
      }
      this.#letGo();
    }
    // Only now: the scenes there are asked until then, and a click goes by what they said.
    this.#dropLate();
  }

  #dropLate(): void {
    if (!this.#late) return;
    clearTimeout(this.#timer);
    this.#late = undefined;
  }

  /**
   * Whether a drag that was let go still waits, which is then the last thing people did. One that
   * began where nothing shows is nothing to them, nor is a frame to select with.
   */
  get undoesFirst(): boolean {
    const { drag } = this.#waiting ?? {};
    if (drag?.held === undefined || drag.moved) return false;
    return this.#hitSince(drag.start) !== undefined;
  }

  /** Takes that drag back. Gives whether there was one. */
  undo(): boolean {
    const { undoesFirst } = this;
    if (this.#late?.drag.held) this.#dropLate();
    return undoesFirst;
  }

  /**
   * Esc, one thing at a time: what is in people's hands or was let go and still waits, then what is
   * selected in a scene, then the clips. That is the only way to let go of a background, which has no
   * place beside it to click. Gives whether there was anything.
   */
  escape(): boolean {
    if (this.#drag) {
      this.cancel();
      return true;
    }
    const { held, moved } = this.#waiting?.drag ?? {};
    if (held || moved) {
      this.#dropLate();
      return true;
    }
    if (this.focus.leave()) return true;
    const { timeline } = this.#sources;
    const { selection, playing } = timeline.getSnapshot();
    // As with a click on nothing: what is selected stays for when it stops.
    if (playing || selection.size === 0) return false;
    timeline.clearSelection();
    return true;
  }

  /** Esc, the pointer going somewhere nobody can see, or the playhead moving away from it. */
  cancel(): void {
    if (!this.#drag) return;
    clearTimeout(this.#timer);
    const { area } = this.#drag;
    this.#drag = undefined;
    this.#sources.properties.cancel();
    this.#set({ dragging: undefined });
    if (area) this.#rest();
  }

  /** Whether people are in the row of the anchor right now, in the properties or the keyframes. */
  get inAnchorRow(): boolean {
    return this.#sources.properties.enteredProperties.some(({ spec }) =>
      /^transform\.anchor[XY]$/.test(spec.path),
    );
  }

  /**
   * A double click types into the text there, at the character under the pointer: also into the one
   * that had the handles, where the first of its clicks went to what is over it. On a handle that
   * gives a text its width it takes that width away again, so that the box goes by the text.
   */
  doubleClick(pointer: OverlayPointer): void {
    this.cancel();
    this.#settle(true);
    const { typing, properties } = this.#sources;
    const { body, grip } = this.#hit(pointer, this.inAnchorRow) ?? {};
    const textOn = (clip: string | undefined) =>
      clip === undefined ? undefined : this.#maker.textOn(this.#view(), clip);
    const front = textOn(body?.clip ?? grip?.clip);
    const text = front ?? textOn(this.#leftBefore);
    if (!text) return;
    if (front && grip) {
      const width = grip.role === "width" ? this.#widthOf(front.clip) : undefined;
      if (width !== undefined) {
        properties.commit([{ owner: { clip: width }, path: "transform.width", op: "clear" }]);
        return;
      }
      // Those on the box of a small text are all over it.
      if (!ON_THE_BOX.has(grip.role)) return;
    }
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

  /** Whether the pointer is a finger, which is on things from farther away. */
  get isTouch(): boolean {
    return this.#touch;
  }

  /** Whether there is anything to grab or to select under the pointer. */
  isOver(pointer: OverlayPointer): boolean {
    return this.#hit(pointer, false) !== undefined;
  }

  /** What is under the pointer, see `pickAt`. */
  #hit(
    pointer: OverlayPointer,
    anchors: boolean,
    scene = this.getSnapshot().scene,
  ): Hit | undefined {
    return pickAt(scene, pointer, { touch: this.#touch, anchors: anchors || pointer.alt });
  }

  /** What dragging it from there does, if anything: what is selected with a clip goes along. */
  #beginOf({ grip, body }: Hit, pointer: OverlayPointer): Gesture | undefined {
    if (grip) return grip.begin(pointer);
    const { bodies, target } = this.getSnapshot().scene;
    const group = bodies.flatMap(({ clip, isGrouped }) => (isGrouped ? [clip] : []));
    // One of several that stays, as a transition carries it, does not go from here either.
    if (!body || (body.clip !== target?.clip && !group.includes(body.clip))) return undefined;
    const along = group.filter((clip) => clip !== body.clip);
    return this.#maker.moveGesture(this.#view(), body.clip, pointer, along);
  }

  #view(): OverlayView {
    const { picked } = this.focus;
    return {
      width: this.#width,
      height: this.#height,
      pointed: this.#pointed,
      focused: picked,
      wasFocusAway: picked !== undefined && picked === this.#away,
      over: this.#late ? [...this.#over, ...this.#late.clips] : this.#over,
      held: this.#drag?.gesture?.frame,
    };
  }

  /* What there is to see. */

  #update(): void {
    const { session, timeline, properties, trials, quality, handles, registrations, textSizes } =
      this.#sources;
    const { ai, elements, preview, typing } = this.#sources;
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
      preview?.getSnapshot().scenes,
      textSizes?.getVersion(),
      this.#pointed,
      this.#over,
      this.#late?.clips,
      ai?.getSnapshot().marks,
      ai?.getSnapshot().quiet,
      elements?.getVersion(),
      typing?.getTyped(),
      typing?.getSnapshot()?.clip,
      this.focus.picked,
      this.#drag?.gesture?.frame,
      this.#drag?.area?.to,
    ];
    if (
      inputs.length === this.#inputs.length &&
      inputs.every((input, index) => input === this.#inputs[index])
    ) {
      return;
    }
    this.#inputs = inputs;
    const scene = this.#maker.scene(this.#view());
    // A pointer that rests is over what has come there since, as when it stopped playing.
    const rests = this.#drag ? undefined : this.#pointer;
    if (rests && this.#asks(clipsToAsk(scene, rests))) {
      this.#update();
      return;
    }
    const hovered = rests
      ? this.#hit(rests, this.inAnchorRow, scene)?.what
      : this.#snapshot.hovered;
    this.#away = scene.isFocusAway ? this.focus.picked : undefined;
    this.#snapshot = { ...this.#snapshot, scene, hovered, marquee: this.#marqueeOn(scene) };
  }

  /** The frame that people drag over the picture right now, with what it touches there. */
  #marqueeOn(scene: OverlayScene): Marquee | undefined {
    const { start, area } = this.#drag ?? {};
    if (!start || !area?.to) return undefined;
    const frame = frameBetween(start, area.to);
    const caught = caughtIn(scene, frame).bodies.map((body) => ({
      clip: body.clip,
      corners: body.frame ?? body.corners,
    }));
    return { frame, adds: area.adds, caught };
  }
}
