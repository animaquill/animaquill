import {
  baseOf,
  buildRenderPlan,
  clipEnd,
  clipOffset,
  clipStart,
  clockOf,
  cornersOf,
  effectiveProperties,
  handleReach,
  invert,
  isInside,
  multiply,
  naturalSizeOf,
  objectKey,
  objectPath,
  objectsOf,
  paramTextOf,
  placementOf,
  scenePositionAt,
  sceneMatrix,
  sceneViewOf,
  showsAt,
  textLookAt,
  shownAt,
  transformPoint,
  type ClipDescription,
  type ClipState,
  type HandleSpec,
  type Matrix,
  type ObjectHandles,
  type Placement,
  type Point,
  type ProjectState,
  type ProjectStore,
  type Rect,
  type Registration,
  type RenderLayer,
  type Size,
  type RenderPlan,
  type TextLook,
  type SceneRegistry,
} from "@animaquill/core";
import {
  add,
  compare,
  formatTime,
  subtract,
  toSeconds,
  type ObjectDescriptor,
  type PropertySpec,
  type PropertyValue,
} from "@animaquill/schema";
import type { SceneStatus } from "@animaquill/render";
import type { PropertyWriter } from "../properties/writer.ts";
import type { TrialSession } from "../properties/trial.ts";
import type { QualitySnapshot } from "../preview/quality.ts";
import type { PreviewSnapshot } from "../preview/status.ts";
import { withShown } from "../preview/link.ts";
import type { TextLayout } from "@animaquill/core/text";
import type { TextSizes } from "../text/sizes.ts";
import { NOTHING_TYPED, withTyped, withTypedValues } from "../text/typed.ts";
import type { TextTyping } from "../text/typing.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { frameTime, type FrameRate } from "../timeline/frames.ts";
import type { ClipBox, TimelineModel } from "../timeline/model.ts";
import { clipVisual, knobAbove } from "./clip-visual.ts";
import type { FrameMoment } from "./compensate.ts";
import {
  resizeCursor,
  type EditorExtension,
  type ExtensionHandle,
  type ExtensionTarget,
  type GripLook,
  type GripRole,
  type Mark,
} from "./extension.ts";
import type { FocusedObject } from "./focus.ts";
import { declarativeGesture, type Gesture, type OverlayPointer } from "./gestures.ts";
import {
  groupGesture,
  handlesInSight,
  inSight,
  isCarried,
  middleOfFrame,
  together,
  uprightAround,
  type GroupHandle,
  type Member,
} from "./group.ts";
import type { AiPresenceSnapshot } from "../workbench/ai-presence.ts";
import type { ElementBoxes } from "./element-boxes.ts";
import type { SceneHandles } from "./scene-handles.ts";
import { worldToScreen, placePicture } from "./screen.ts";
import { PropertyBinds, numberIn, specsOf, bindsOf, type BindPlace } from "./binds.ts";
import { frameAround, type Cover } from "./cover.ts";
import { REACH } from "./pick.ts";
import { SQUARE, roundingOf, type Rounding } from "./round-frame.ts";

/** The editing of the kinds of objects the editor knows, by their type. */
const EXTENSIONS: ReadonlyMap<string, EditorExtension> = new Map(
  [clipVisual].map((extension) => [extension.objectType, extension]),
);

/** Something on the overlay to grab, with what happens then. */
export interface Grip {
  /** The same from one picture to the next, for as long as it is the same handle. */
  readonly id: string;
  readonly role: GripRole;
  readonly detail: string;
  /** None where it is of the frame around several clips. */
  readonly clip?: string;
  /** The name of the object a handle of code is of. */
  readonly object?: string;
  /** What a handle of code does to its object. `detail` is empty where no other one does the same. */
  readonly does?: "move" | "rotate" | "scale";
  /** It scales one number, so that both directions change alike with or without Shift. */
  readonly isUniform?: boolean;
  /** Where it is on the overlay. */
  readonly at: Point;
  readonly look: GripLook;
  /** Which way the box it belongs to is turned on the screen, in radians, for drawing it. */
  readonly angle: number;
  readonly cursor: string;
  readonly begin: (pointer: OverlayPointer) => Gesture | undefined;
}

/** A clip on the picture, for clicking on it. */
export interface Body {
  readonly clip: string;
  readonly corners: readonly Point[];
  /** Whether it covers all of the picture, as a background does, or a scene with a few things on it. */
  readonly fills: boolean;
  /** Whether it covers most of it, as such a scene still does when it is moved a bit. */
  readonly isLarge: boolean;
  /** One of several selected ones that go together: a drag of any of them moves them all. */
  readonly isGrouped?: true;
  /**
   * Nobody sees it where its frame is now: it is clear all over, or a transition carries it. A frame
   * that people drag over the picture leaves it out.
   */
  readonly isUnseen?: true;
  /**
   * What it is called on the timeline, where it gets a frame with that on it under the pointer, as a
   * press selects and moves it. What is selected shows already, and the frame of one that covers the
   * picture would only be its edges.
   */
  readonly name?: string;
  /** That frame, where a scene shows less than all of its own: around what it shows. */
  readonly frame?: readonly Point[];
  /**
   * The lines of a text without a background, each with its corners: all else of its frame is clear,
   * which can be most of it where the text has a width of its own.
   */
  readonly lines?: readonly (readonly Point[])[];
  /** Of a scene that runs: most of its frame may be clear. One that does not is all of its frame. */
  readonly isScene?: true;
  /** There is no picture yet of the code it has now, which can take a while. */
  readonly isOpening?: true;
  /**
   * Nobody can tell yet what there is to grab in its scene on the frame it shows: that has not said
   * where things are, or not what it registered, which can come a moment later.
   */
  readonly isSilent?: true;
  /**
   * Where the picture of a scene has something, over all of its frame, for the one with handles and
   * those the pointer is on, see `OverlayView.over`. Nothing until that is known.
   */
  readonly cover?: Cover | undefined;
}

/** Something a scene registered and says where it is. */
export interface SceneElement {
  readonly clip: string;
  /** What it is in the project: its properties are `<id>.…`. */
  readonly id: string;
  readonly name: string;
  /** Around it; none where it only has handles. */
  readonly corners: readonly Point[];
  /** How far the corners of that are rounded, which is where the pointer is on it. */
  readonly round: Rounding;
  /** What the scene said of what is in front, as in CSS; 0 where it said nothing. */
  readonly zIndex: number;
  /** The ids of its handles. */
  readonly grips: readonly string[];
  /** The handle that moves it, which a press anywhere in its frame takes hold of. */
  readonly move?: Grip | undefined;
  /** The properties that handle changes, as its clip has them. */
  readonly place?: FocusedObject["place"];
}

export interface OverlayScene {
  readonly marks: readonly Mark[];
  /** In the order they are drawn: the last is on top. */
  readonly grips: readonly Grip[];
  /** The clips on the picture that a press selects, front first. It goes through locked tracks. */
  readonly bodies: readonly Body[];
  /** The clip with handles, as it is in `bodies`. */
  readonly target: Body | undefined;
  /**
   * What is in it, from the back to the front as its scene says it (`ObjectPlaces.at`), which is all
   * that is known here of what covers what.
   */
  readonly elements: readonly SceneElement[];
  /** The one of them that is selected, where it shows now: see `ObjectFocus`. */
  readonly focused?: SceneElement | undefined;
  /** Whether that does not show on this frame, or did not when that was known last. */
  readonly isFocusAway?: true;
  /** The same of the clips under the pointer without handles, see `OverlayView.over`. */
  readonly ahead: readonly SceneElement[];
  /** The text people type into, which has no handles meanwhile. */
  readonly typing?: TextOnPicture | undefined;
}

/** Where the lines and characters of a text are on the overlay. */
export interface TextOnPicture {
  readonly clip: string;
  readonly layout: TextLayout;
  readonly look: TextLook;
  /** From its layout to the overlay. */
  readonly toScreen: Matrix;
}

/** The parts of the workbench the overlay goes by. */
export interface OverlaySources {
  readonly session: {
    readonly store: ProjectStore | undefined;
    subscribe(listener: () => void): () => void;
  };
  readonly timeline: TimelineEditor;
  readonly properties: PropertyWriter;
  readonly trials: TrialSession;
  readonly quality: { getSnapshot(): QualitySnapshot; subscribe(listener: () => void): () => void };
  readonly handles: SceneHandles;
  /** Where AI is in the project, and where the elements of scenes are that it is at. */
  readonly ai?: {
    getSnapshot(): AiPresenceSnapshot;
    subscribe(listener: () => void): () => void;
  };
  readonly elements?: ElementBoxes;
  /** How scenes are doing, by clip. */
  readonly preview?: {
    getSnapshot(): Pick<PreviewSnapshot, "scenes">;
    subscribe(listener: () => void): () => void;
  };
  readonly registrations: SceneRegistry & {
    subscribe(listener: () => void): () => void;
    getVersion(): number;
  };
  /** What a clip offers beyond what the editor knows by itself, as the properties tab has it. */
  readonly describe: (clip: ClipState) => ClipDescription | undefined;
  /** What a clip is called on the timeline. */
  readonly nameOf: (clip: ClipState) => string;
  /** The boxes of texts. */
  readonly textSizes?: Pick<TextSizes, "sizeOf" | "layoutOf" | "subscribe" | "getVersion">;
  /** Typing right on the picture. */
  readonly typing?: Pick<TextTyping, "getSnapshot" | "getTyped" | "subscribe" | "start">;
  /** People clicked on something in the scene of a clip: its properties come into view. */
  readonly show?: (clip: string, object: string) => void;
  readonly messages: OverlayMessages;
}

export interface OverlayMessages {
  /** A drag stopped because what it changes went away, for an undo or in another window. */
  gone(): void;
}

/** Nothing to see. */
export const EMPTY: OverlayScene = {
  marks: [],
  grips: [],
  bodies: [],
  target: undefined,
  elements: [],
  ahead: [],
};

/** What the scene depends on that the overlay knows by itself. */
export interface OverlayView {
  /** The size of the frame of the compositor, in CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** Clips something else points at now. */
  readonly pointed: ReadonlySet<string>;
  /** What is selected in the scene of the selected clip. */
  readonly focused: FocusedObject | undefined;
  /** Whether that was away before, see `OverlayScene.isFocusAway`. */
  readonly wasFocusAway: boolean;
  /**
   * The clips with scenes under the pointer, as far as a press can go to them, front first. What is
   * in them and where their pictures have something is known before that, also while another scene
   * has the handles, so that the same press can take hold of it, or go past one that is clear there.
   * While people drag a frame over the picture, these are all that it can touch.
   */
  readonly over: readonly string[];
  /** The frame around several clips while a handle of it is held, see `Gesture.frame`. */
  readonly held?: readonly Point[] | undefined;
}

/** What is the same about every clip while one picture is worked out. */
interface Frame {
  readonly view: OverlayView;
  readonly state: ProjectState;
  readonly model: TimelineModel;
  readonly frame: number;
  readonly seconds: number;
  readonly plan: RenderPlan;
  readonly settled: ReadonlyMap<string, RenderLayer>;
  readonly toScreen: Matrix;
  readonly toWorld: Matrix;
  /** Where the picture is on the overlay. */
  readonly picture: Rect;
}

/** A clip on the picture. */
interface Placed {
  readonly layer: RenderLayer;
  readonly box: ClipBox;
  readonly placement: Placement;
  /** The size of its media as the project knows it, if it knows. */
  readonly natural: Size | undefined;
  /** From its box to the overlay. */
  readonly boxToScreen: Matrix;
  readonly corners: readonly Point[];
}

const isScene = ({ layer }: Placed): boolean => layer.source.kind === "scene";

/**
 * What is selected in a scene, as far as it has a frame that people see. With its clip, as the
 * scenes of two clips can have something by the same id.
 */
const shownIn = (
  elements: readonly SceneElement[],
  focused: FocusedObject | undefined,
): SceneElement | undefined =>
  elements.find(
    ({ clip, id, corners }) => clip === focused?.clip && id === focused.id && corners.length > 0,
  );

/** What a scene is while it shows nothing and is not going to, until people do something about it. */
const NOT_RUNNING: ReadonlySet<SceneStatus["state"]> = new Set([
  "off",
  "stopped",
  "too-new",
  "unsupported",
]);

/** Eight places along a side, in the middle of as many parts of it. */
const PLACES = Array.from({ length: 8 }, (_, index) => (index + 0.5) / 8);

/** A clip on the picture as clicks see it. It still fills the picture where a pixel is left over. */
function bodyOf({ layer, corners }: Placed, { picture: { x, y, width, height } }: Frame): Body {
  const inside = { x: x + 1, y: y + 1, width: width - 2, height: height - 2 };
  const fills = cornersOf([1, 0, 0, 1, 0, 0], inside).every((corner) => isInside(corners, corner));
  const on = PLACES.flatMap((across) =>
    PLACES.filter((down) => isInside(corners, { x: x + across * width, y: y + down * height })),
  );
  const isLarge = fills || on.length > (PLACES.length * PLACES.length) / 2;
  return { clip: layer.id, corners, fills, isLarge };
}

/** What a clip shows: its properties with what is being tried or dragged on top. */
function shownProperties(
  clip: ClipState,
  previewed: ReadonlyMap<string, PropertyValue | undefined> | undefined,
): Readonly<Record<string, PropertyValue>> {
  const properties = effectiveProperties(clip);
  if (!previewed || previewed.size === 0) return properties;
  const shown: Record<string, PropertyValue> = { ...properties };
  for (const [path, value] of previewed) {
    if (value === undefined) delete shown[path];
    else shown[path] = value;
  }
  return shown;
}

/**
 * What there is to see over the picture, and what each part of it does when it is grabbed: the box of
 * the selected clip with its handles, the path its keys make, and what the code of its scene says can
 * be grabbed. Works on what the parts of the workbench say right now, and holds on to nothing: when
 * to do this again is up to `OverlayEditor`.
 */
export class OverlaySceneMaker {
  readonly #sources: OverlaySources;
  readonly #binds: PropertyBinds;

  constructor(sources: OverlaySources) {
    this.#sources = sources;
    this.#binds = new PropertyBinds(sources);
  }

  /** Also says which scenes have to tell where the objects of their code are, for the next time. */
  scene(view: OverlayView): OverlayScene {
    const frame = this.#frame(view);
    const { handles, timeline } = this.#sources;
    const safe = this.#safeArea(view);
    if (!frame) {
      handles.want([]);
      this.#sources.elements?.want(new Map());
      const empty = safe ? { ...EMPTY, marks: [safe] } : EMPTY;
      return view.wasFocusAway ? { ...empty, isFocusAway: true } : empty;
    }
    const { selection } = timeline.getSnapshot();
    const showing = frame.plan.layers.filter((layer) => showsAt(layer, frame.seconds));
    const placed = showing.flatMap((layer) => this.#placed(frame, layer) ?? []);
    const selected = placed.filter(({ layer }) => selection.has(layer.id));
    // Handles are for one clip with a picture, as the properties tab is, wherever the others are.
    const pictures = frame.plan.layers.filter(({ id }) => selection.has(id)).length;
    const isLocked = ({ layer }: Placed) =>
      frame.model.rowOfClip.get(layer.id)?.track.locked === true;
    const [only] = selected;
    const target = pictures === 1 && only && this.#isChangeable(only) ? only : undefined;
    // Several go together. One that a transition carries around stays, as nobody sees where it is.
    const isAway = ({ layer }: Placed) => isCarried(layer, frame.plan.joins, frame.seconds);
    const stays = (one: Placed) => isLocked(one) || (pictures > 1 && isAway(one));
    const isGrouped = (one: Placed) =>
      pictures > 1 && selection.has(one.layer.id) && this.#isChangeable(one) && !stays(one);
    const bodies = placed
      .filter((one) => !isLocked(one))
      .filter(({ layer }) => selection.has(layer.id) || shownAt(layer, frame.seconds) > 0)
      .map((one): Body => {
        const lines = this.#linesOf(frame, one);
        const isAsked = one === target || view.over.includes(one.layer.id);
        const cover = isAsked ? this.#coverOf(frame, one) : undefined;
        const runs = isScene(one) && this.#isRunning(one);
        const isUnseen = shownAt(one.layer, frame.seconds) <= 0 || isAway(one);
        const body: Body = {
          ...bodyOf(one, frame),
          ...(lines && { lines }),
          ...(isGrouped(one) && { isGrouped: true }),
          ...(isUnseen && { isUnseen: true }),
          ...(runs && { isScene: true }),
          ...(isAsked && this.#isOpening(one) && { isOpening: true }),
          ...(runs && this.#isSilent(one) && { isSilent: true }),
          ...(cover && { cover }),
        };
        if (selection.has(body.clip) || !this.#isChangeable(one)) return body;
        const name = this.#sources.nameOf(one.box.clip);
        const around = cover?.isMost ? undefined : cover?.around;
        const framed = around && frameAround(around, body.corners);
        if (framed) return { ...body, name, frame: framed };
        return body.fills ? body : { ...body, name };
      })
      .toReversed();
    const marks: Mark[] = [...(safe ? [safe] : []), ...this.#aiMarks(frame, placed)];
    const grips: Grip[] = [];
    const elements: SceneElement[] = [];
    for (const one of selected) {
      if (one === target) continue;
      marks.push({
        kind: "outline",
        clip: one.layer.id,
        corners: one.corners,
        style: stays(one) ? "stays" : "selected",
      });
    }
    // What the chat points at shows as if selected, while the pointer is on it.
    for (const one of placed) {
      if (!view.pointed.has(one.layer.id) || selection.has(one.layer.id)) continue;
      marks.push({ kind: "outline", clip: one.layer.id, corners: one.corners, style: "selected" });
    }
    const typed = this.#sources.typing?.getSnapshot()?.clip;
    const typing = typed === undefined ? undefined : placed.find(({ layer }) => layer.id === typed);
    const group = placed.filter(isGrouped);
    // One that is left goes by itself, as before there were others: it is only dragged.
    if (!typing && (group.length > 1 || view.held)) this.#groupFrame(frame, group, marks, grips);
    const inTarget: Mark[] = [];
    if (target && !typing) this.#targetScene(frame, target, inTarget, grips, elements);
    const focused = shownIn(elements, view.focused);
    // Without an answer it is as before, or its frame and that of the clip would take turns while
    // people go from frame to frame.
    const isFocusAway =
      view.focused !== undefined &&
      !focused &&
      (view.wasFocusAway || this.#isKnown(view.focused, placed, target));
    // A line without gaps is around what the keys are about, which can be something in its scene.
    const outlined = typing ?? target;
    if (outlined) {
      const isAround = typing !== undefined || view.focused === undefined || isFocusAway;
      const style = isAround ? "target" : "selected";
      const { layer, corners } = outlined;
      marks.push({ kind: "outline", clip: layer.id, corners, style }, ...inTarget);
    }
    const ahead: SceneElement[] = [];
    const others = placed.filter(
      (one) => view.over.includes(one.layer.id) && one !== target && isScene(one),
    );
    // Only what a press takes hold of counts there: their handles come once they are selected.
    for (const one of others) {
      if (this.#isChangeable(one)) this.#codeHandles(frame, one, [], [], ahead);
    }
    const asked = target && isScene(target) ? [target, ...others] : others;
    handles.want(asked.map(({ layer }) => layer.id));
    return {
      marks,
      grips,
      bodies,
      target:
        target && (bodies.find(({ clip }) => clip === target.layer.id) ?? bodyOf(target, frame)),
      elements,
      focused,
      ...(isFocusAway && { isFocusAway }),
      ahead,
      typing: typing && this.#textOf(frame, typing),
    };
  }

  /** Where the text of a clip is on the picture. */
  textOn(view: OverlayView, clip: string): TextOnPicture | undefined {
    const frame = this.#frame(view);
    const layer = frame?.plan.layers.find(({ id }) => id === clip);
    const placed = frame && layer && this.#placed(frame, layer);
    return placed && this.#textOf(frame, placed);
  }

  /** See `Body.lines`. */
  #linesOf(frame: Frame, placed: Placed): Body["lines"] {
    const text = this.#textOf(frame, placed);
    if (!text || text.look.background) return undefined;
    return text.layout.lines
      .filter(({ width }) => width > 0)
      .map((line) => cornersOf(text.toScreen, line));
  }

  #isRunning(one: Placed): boolean {
    const state = this.#stateOf(one);
    return state === undefined || !NOT_RUNNING.has(state);
  }

  #isOpening(one: Placed): boolean {
    const { id, source } = one.layer;
    if (source.kind !== "scene") return false;
    const state = this.#stateOf(one);
    if (state !== undefined) return state === "opening" || state === "retrying";
    // It runs, which it does for a while before it has drawn anything. After a change of its code the
    // picture of what it was before stays until then.
    return !this.#sources.handles.hasPicture(id, source.revision);
  }

  /** See `Body.isSilent`. */
  #isSilent({ layer: { id, source } }: Placed): boolean {
    const { handles, registrations } = this.#sources;
    if (source.kind !== "scene") return false;
    return !handles.hasSaid(id) || !registrations.registrationOf(source.revision, () => "");
  }

  /** How the scene of a clip is doing. Nothing where it is fine. */
  #stateOf({ layer }: Placed): SceneStatus["state"] | undefined {
    return this.#sources.preview?.getSnapshot().scenes.get(layer.id)?.state;
  }

  /** See `Body.cover`. */
  #coverOf(frame: Frame, { layer }: Placed): Body["cover"] {
    const { source } = layer;
    if (source.kind !== "scene") return undefined;
    const sceneFrame = scenePositionAt(layer, frame.seconds, frame.plan.scenes.fps);
    return this.#sources.handles.coverOf(layer.id, source.revision, sceneFrame);
  }

  #textOf(
    { seconds }: Frame,
    { layer, placement: { picture }, boxToScreen }: Placed,
  ): TextOnPicture | undefined {
    const layout = this.#sources.textSizes?.layoutOf(layer);
    if (!layout) return undefined;
    // The layout counts from the top left of its box.
    const toScreen = multiply(boxToScreen, [1, 0, 0, 1, picture.x, picture.y]);
    const look = textLookAt(layer.channels, clockOf(layer, seconds));
    return { clip: layer.id, layout, look, toScreen };
  }

  /** Dragging a clip itself, where it has no handle, and those that go along with it. */
  moveGesture(
    view: OverlayView,
    clip: string,
    pointer: OverlayPointer,
    along: readonly string[] = [],
  ): Gesture | undefined {
    const frame = this.#frame(view);
    const held = frame && this.#moveOf(frame, clip, pointer);
    if (!held || along.length === 0) return held;
    return together(
      held,
      along.flatMap((other) => this.#moveOf(frame, other, pointer) ?? []),
    );
  }

  /** The frame around several clips that go together, with a handle at each corner and one above it. */
  #groupFrame(frame: Frame, group: readonly Placed[], marks: Mark[], grips: Grip[]): void {
    const { view } = frame;
    const fits = (point: Point) => this.#fits(view, point);
    const corners = view.held ?? uprightAround(group.flatMap((one) => one.corners));
    const [nw, ne] = corners;
    if (!nw || !ne) return;
    const middle = middleOfFrame(corners);
    const angle = Math.atan2(ne.y - nw.y, ne.x - nw.x);
    // Its way down is a quarter of a turn on, also where it has no height.
    const down = { x: -Math.sin(angle), y: Math.cos(angle) };
    let top = { x: (nw.x + ne.x) / 2, y: (nw.y + ne.y) / 2 };
    let knob = knobAbove(top, down, fits);
    if (!fits(knob)) {
      top = inSight(top, view, REACH);
      knob = knobAbove(top, down, fits);
    }
    const handles = handlesInSight(corners, view, REACH);
    marks.push({ kind: "group", corners }, { kind: "stem", from: top, to: knob });
    const ids = group.map(({ layer }) => layer.id);
    const begin = (handle: GroupHandle) => (pointer: OverlayPointer) =>
      this.#groupGesture(view, ids, handle, corners, pointer);
    for (const [index, side] of (["nw", "ne", "se", "sw"] as const).entries()) {
      const at = handles[index];
      if (!at) continue;
      grips.push({
        id: `group scale ${side}`,
        role: "scaleAll",
        detail: side,
        look: "corner",
        at,
        angle,
        cursor: resizeCursor(at.x - middle.x, at.y - middle.y),
        begin: begin({ kind: "scale", at }),
      });
    }
    grips.push({
      id: "group rotate",
      role: "rotateAll",
      detail: "rotate",
      look: "rotate",
      at: knob,
      angle,
      cursor: "grab",
      begin: begin({ kind: "rotate" }),
    });
  }

  /** What a handle of the frame around several clips does with all of them. */
  #groupGesture(
    view: OverlayView,
    clips: readonly string[],
    handle: GroupHandle,
    corners: readonly Point[],
    pointer: OverlayPointer,
  ): Gesture | undefined {
    const frame = this.#frame(view);
    if (!frame) return undefined;
    const own = handle.kind === "scale" ? "scale" : "rotation";
    const members = clips.flatMap((clip): Member[] => {
      const layer = frame.plan.layers.find(({ id }) => id === clip);
      const placed = layer && this.#placed(frame, layer);
      if (!placed || !this.#isChangeable(placed)) return [];
      const { transform } = placed.placement;
      // What the position goes from, which is not the middle of the picture for a text.
      const base = baseOf(layer);
      return this.#extensionsOf(placed).flatMap(({ object }): Member[] => {
        const bind = this.#binds.binder(placeOf(frame, placed), object);
        const x = bind("transform.x", transform.x - base.x);
        const y = bind("transform.y", transform.y - base.y);
        const bound = bind(`transform.${own}`, transform[own]);
        if (!x || !y || !bound) return [];
        return [{ at: { x: transform.x, y: transform.y }, x, y, own: bound }];
      });
    });
    if (members.length === 0) return undefined;
    return groupGesture(handle, corners, frame.toWorld, members, pointer);
  }

  #moveOf(frame: Frame, clip: string, pointer: OverlayPointer): Gesture | undefined {
    const layer = frame.plan.layers.find(({ id }) => id === clip);
    const target = layer && this.#placed(frame, layer);
    if (!target || !this.#isChangeable(target)) return undefined;
    const context = this.#extensionTarget(frame, target);
    for (const { object, extension } of this.#extensionsOf(target)) {
      const handle = extension.body?.(context);
      if (!handle) continue;
      const binds = this.#binds.binds(
        placeOf(frame, target),
        handle,
        specsOf(object),
        context.properties,
      );
      return binds && declarativeGesture(handle, frame.toWorld, binds, pointer);
    }
    return undefined;
  }

  #frame(view: OverlayView): Frame | undefined {
    const { session, timeline, properties, quality } = this.#sources;
    const state = session.store?.getState();
    const { model } = timeline;
    const size = quality.getSnapshot().size;
    if (!state || !model || !size || timeline.getSnapshot().playing) return undefined;
    const settledPlan = buildRenderPlan(state, model.id);
    if (!settledPlan) return undefined;
    const frame = timeline.shownFrame;
    const seconds = frame / model.rate.fps;
    const typed = this.#sources.typing?.getTyped() ?? NOTHING_TYPED;
    const shown = withTypedValues(properties.getPreviewed(), typed);
    const sizes = { frame: { width: view.width, height: view.height }, ...size };
    const toScreen = worldToScreen(settledPlan, sizes, seconds);
    const toWorld = toScreen && invert(toScreen);
    if (!toScreen || !toWorld) return undefined;
    return {
      view,
      state,
      model,
      frame,
      seconds,
      plan: withShown(state, withTyped(state, settledPlan, typed), shown),
      settled: new Map(settledPlan.layers.map((layer) => [layer.id, layer])),
      toScreen,
      toWorld,
      picture: placePicture(sizes.frame, size),
    };
  }

  #placed(frame: Frame, layer: RenderLayer): Placed | undefined {
    const box = frame.model.boxes.get(layer.id);
    if (!box) return undefined;
    const natural = naturalSizeOf(frame.state, box.clip) ?? this.#sources.textSizes?.sizeOf(layer);
    // Until a text can be laid out, there is nothing of it to put handles around.
    if (layer.source.kind === "text" && !natural) return undefined;
    const placement = placementOf(layer, frame.seconds, natural, frame.plan.stage);
    const boxToScreen = multiply(frame.toScreen, placement.matrix);
    return {
      layer,
      box,
      placement,
      natural,
      boxToScreen,
      corners: cornersOf(boxToScreen, placement.picture),
    };
  }

  /**
   * The safe area of the master format, as a dashed frame inside the picture, also while it plays.
   * Nothing of an export.
   */
  #safeArea({ width, height }: OverlayView): Mark | undefined {
    const area = this.#sources.session.store?.getState().manifest.formats[0]?.safeArea;
    const size = this.#sources.quality.getSnapshot().size;
    if (!area || !size || !(width > 0 && height > 0)) return undefined;
    const picture = placePicture({ width, height }, size);
    const left = picture.x + picture.width * area.left;
    const right = picture.x + picture.width * (1 - area.right);
    const top = picture.y + picture.height * area.top;
    const bottom = picture.y + picture.height * (1 - area.bottom);
    if (!(right > left && bottom > top)) return undefined;
    const corners = [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ];
    return { kind: "safe", corners };
  }

  /**
   * Where AI is on the picture, while nothing plays: around the clips it looks at and changes, and
   * around those it changed last until people go on to something else. A clip that it only touches
   * at elements of its scene is marked there, as soon as the scene says where they are.
   */
  #aiMarks(frame: Frame, placed: readonly Placed[]): Mark[] {
    const { ai, elements } = this.#sources;
    const { marks: known, quiet } = ai?.getSnapshot() ?? {};
    const wanted = new Map<string, readonly string[]>();
    const marks: Mark[] = [];
    if (known && known.size > 0) {
      for (const one of placed) {
        const { layer } = one;
        const mark = known.get(objectKey({ kind: "clip", id: layer.id, timeline: frame.model.id }));
        if (!mark || (!mark.doing && quiet) || shownAt(layer, frame.seconds) <= 0) continue;
        const { source } = layer;
        const inside: Mark[] = [];
        if (mark.elements && source.kind === "scene") {
          wanted.set(layer.id, mark.elements);
          // Elements say where they are from the corner of their page.
          const { width: across, height: down } = this.#sceneViewOf(frame, layer);
          const toScreen = multiply(this.#sceneToScreen(frame, one), [
            1,
            0,
            0,
            1,
            -across / 2,
            -down / 2,
          ]);
          for (const { box } of elements?.of(layer.id, source.revision) ?? []) {
            const [x, y, width, height] = box;
            const corners = cornersOf(toScreen, { x, y, width, height });
            inside.push({ kind: "ai", corners, mark });
          }
        }
        if (inside.length === 0) inside.push({ kind: "ai", corners: one.corners, mark });
        marks.push(...inside);
      }
    }
    elements?.want(wanted);
    return marks;
  }

  /** From the page of the scene of a clip to the overlay. */
  #sceneToScreen(frame: Frame, { layer, placement, boxToScreen }: Placed): Matrix {
    return multiply(boxToScreen, sceneMatrix(this.#sceneViewOf(frame, layer), placement.box));
  }

  /** How large the page of the scene of a clip is. */
  #sceneViewOf({ settled, plan }: Frame, layer: RenderLayer): Size {
    return sceneViewOf(settled.get(layer.id) ?? layer, plan.stage);
  }

  /** Whether a handle there can be seen and grabbed. */
  #fits({ width, height }: OverlayView, { x, y }: Point): boolean {
    return x >= REACH && y >= REACH && x <= width - REACH && y <= height - REACH;
  }

  /** Whether the handles of a clip can change anything now: not on a locked track, not while comparing. */
  #isChangeable({ layer }: Placed): boolean {
    const { timeline, trials } = this.#sources;
    if (trials.getSnapshot().comparing) return false;
    return timeline.model?.rowOfClip.get(layer.id)?.track.locked !== true;
  }

  #targetScene(
    frame: Frame,
    target: Placed,
    marks: Mark[],
    grips: Grip[],
    elements: SceneElement[],
  ): void {
    const context = this.#extensionTarget(frame, target);
    for (const { object, extension } of this.#extensionsOf(target)) {
      const scene = extension.handles(context);
      marks.push(...scene.marks);
      for (const handle of scene.handles) {
        grips.push(this.#extensionGrip(frame, target, object, context, handle));
      }
    }
    // What code objects say is inside the clip, so it goes on top, and wins where both are.
    if (isScene(target)) this.#codeHandles(frame, target, marks, grips, elements);
  }

  /**
   * Whether it is known if something in the scene of a clip shows: not before its scene has said who
   * is on this frame, nor where nobody asks it, as with a locked track or while comparing.
   */
  #isKnown({ clip }: FocusedObject, placed: readonly Placed[], target: Placed | undefined) {
    const own = placed.find(({ layer }) => layer.id === clip);
    return !own || (own === target && !this.#isSilent(own));
  }

  /** The built-in kinds of object of a clip that have an extension, in the order it has them. */
  #extensionsOf({ box }: Placed) {
    const objects = this.#sources.describe(box.clip)?.objects ?? objectsOf(box.clip);
    return objects.flatMap((object) => {
      const extension = object.type === undefined ? undefined : EXTENSIONS.get(object.type);
      return extension ? [{ object, extension }] : [];
    });
  }

  #extensionTarget(frame: Frame, target: Placed): ExtensionTarget {
    const { layer, box, placement } = target;
    const previewed = this.#sources.properties.getPreviewed().get(layer.id);
    return {
      clip: layer.id,
      layer,
      placement,
      knowsSize: target.natural !== undefined,
      toScreen: frame.toScreen,
      toWorld: frame.toWorld,
      properties: shownProperties(box.clip, previewed),
      clock: clockOf(layer, frame.seconds),
      fps: frame.model.rate.fps,
      frames: (from, to) => framesOf(box.clip, frame.model.rate, from, to),
      fits: (point) => this.#fits(frame.view, point),
    };
  }

  #extensionGrip(
    frame: Frame,
    target: Placed,
    object: ObjectDescriptor,
    context: ExtensionTarget,
    handle: ExtensionHandle,
  ): Grip {
    const { id, role, detail, at, look, angle, cursor } = handle;
    return {
      id: `${target.layer.id} ${id}`,
      role,
      detail,
      clip: target.layer.id,
      at,
      look,
      angle,
      cursor,
      begin: (pointer) => {
        if (!handle.handle)
          return handle.solve?.(this.#binds.binder(placeOf(frame, target), object), pointer);
        const binds = this.#binds.binds(
          placeOf(frame, target),
          handle.handle,
          specsOf(object),
          context.properties,
        );
        return binds && declarativeGesture(handle.handle, frame.toWorld, binds, pointer);
      },
    };
  }

  #codeHandles(
    frame: Frame,
    target: Placed,
    marks: Mark[],
    grips: Grip[],
    elements: SceneElement[],
  ): void {
    const { layer, box } = target;
    const { source } = layer;
    if (source.kind !== "scene") return;
    const { handles, registrations, describe } = this.#sources;
    // What the scene registered with the parameters of this clip, as far as that is known.
    const found = registrations.registrationOf(source.revision, (path) =>
      paramTextOf(box.clip, path),
    );
    const registration = found?.registration;
    const sceneFrame = scenePositionAt(layer, frame.seconds, frame.plan.scenes.fps);
    const settled = frame.settled.get(layer.id) ?? layer;
    const view = sceneViewOf(settled, frame.plan.stage);
    const reach = handleReach(view);
    const objects = handles.of(layer.id, source.revision, sceneFrame, registration, reach);
    if (objects.length === 0 || !registration) return;
    const sceneToScreen = this.#sceneToScreen(frame, target);
    const toScene = invert(sceneToScreen);
    if (!toScene) return;
    const described = describe(box.clip)?.objects ?? [];
    const shown = shownProperties(box.clip, this.#sources.properties.getPreviewed().get(layer.id));
    const clock = clockOf(layer, frame.seconds);
    const onScreen = ([x, y]: readonly [number, number]) => transformPoint(sceneToScreen, { x, y });
    for (const entry of objects) {
      const registered = registration.objects.find(({ id }) => id === entry.object);
      const own = described.find(({ id }) => id === `object.${entry.object}`);
      if (!registered || !own) continue;
      const specOf = (bind: string) => specFor(registration, registered, own, bind);
      const valueOf = (bind: string) => {
        const spec = specOf(bind);
        return spec && numberIn(shown, spec, clock);
      };
      const name = registered.name ?? registered.id;
      let corners: readonly Point[] = [];
      let round = SQUARE;
      if (entry.bounds) {
        const [x, y, width, height, radius = 0] = entry.bounds;
        round = roundingOf(width, height, radius);
        corners = cornersOf(sceneToScreen, { x, y, width, height });
        marks.push({ kind: "bounds", corners, clip: layer.id, element: own.id });
      }
      const mine: string[] = [];
      const movers: { readonly move: Grip; readonly place: SceneElement["place"] }[] = [];
      for (const handle of entry.handles) {
        const grip = this.#codeGrip(frame, target, entry, handle, {
          name,
          onScreen,
          toScene,
          specOf,
          valueOf,
          shown,
          marks,
        });
        if (!grip) continue;
        grips.push(grip);
        mine.push(grip.id);
        if (handle.kind !== "move") continue;
        const { x, y } = handle.bind;
        const pathOf = (bind: string | undefined) =>
          bind === undefined ? undefined : specOf(bind)?.path;
        movers.push({ move: grip, place: { x: pathOf(x), y: pathOf(y) } });
      }
      // With several, as at both ends of a line, or one outside of it, none of them is all of it.
      const [mover, another] = movers;
      const all = mover && !another && isInside(corners, mover.move.at) ? mover : undefined;
      const { zIndex = 0 } = entry;
      elements.push({
        clip: layer.id,
        id: own.id,
        name,
        corners,
        round,
        zIndex,
        grips: mine,
        ...all,
      });
    }
  }

  #codeGrip(
    frame: Frame,
    target: Placed,
    entry: ObjectHandles,
    handle: HandleSpec,
    tools: {
      readonly name: string;
      readonly onScreen: (point: readonly [number, number]) => Point;
      readonly toScene: Matrix;
      readonly specOf: (bind: string) => PropertySpec | undefined;
      readonly valueOf: (bind: string) => number | undefined;
      readonly shown: Readonly<Record<string, PropertyValue>>;
      readonly marks: Mark[];
    },
  ): Grip | undefined {
    const { name, onScreen, toScene, specOf, valueOf, shown, marks } = tools;
    // What does not bind properties of its own object is no handle of it.
    if ("id" in handle && bindsOf(handle).some((bind) => !specOf(bind))) return undefined;
    if (!("id" in handle)) {
      if (handle.kind === "circle") {
        const radius = this.#onScreenLength(onScreen, handle.at, handle.radius);
        marks.push({ kind: "ring", at: onScreen(handle.at), radius });
      } else marks.push({ kind: "line", points: handle.points.map(onScreen), closed: false });
      return undefined;
    }
    let at = onScreen(handle.at);
    let look: GripLook = handle.kind === "move" ? "point" : "scale";
    if (handle.kind === "rotate") {
      const value = valueOf(handle.bind) ?? 0;
      const turn = (value * Math.PI) / 180;
      const [x, y] = handle.at;
      const ring = this.#onScreenLength(onScreen, handle.at, handle.radius);
      marks.push({ kind: "ring", at: onScreen(handle.at), radius: ring });
      at = onScreen([x + Math.cos(turn) * handle.radius, y + Math.sin(turn) * handle.radius]);
      look = "knob";
    }
    const { layer } = target;
    const isOnly = entry.handles.filter(({ kind }) => kind === handle.kind).length === 1;
    const cursor =
      handle.kind === "scale"
        ? resizeCursor(at.x - onScreen(handle.center).x, at.y - onScreen(handle.center).y)
        : handle.kind === "rotate"
          ? "grab"
          : "move";
    return {
      id: `${layer.id} object ${entry.object} ${handle.id}`,
      role: "object",
      detail: isOnly ? "" : handle.id,
      clip: layer.id,
      object: name,
      does: handle.kind,
      ...(handle.kind === "scale" && { isUniform: typeof handle.bind === "string" }),
      at,
      look,
      angle: 0,
      cursor,
      begin: (pointer) => {
        const binds = this.#binds.binds(placeOf(frame, target), handle, specOf, shown);
        return binds && declarativeGesture(handle, toScene, binds, pointer);
      },
    };
  }

  /** How long a length of a scene is on the screen, which is the same in every direction. */
  #onScreenLength(
    onScreen: (point: readonly [number, number]) => Point,
    [x, y]: readonly [number, number],
    length: number,
  ): number {
    const from = onScreen([x, y]);
    const to = onScreen([x + length, y]);
    return Math.hypot(to.x - from.x, to.y - from.y);
  }
}

/** Where a drag of a clip writes. */
const placeOf = (frame: Frame, { layer, box }: Placed): BindPlace => ({
  box,
  frame: frame.frame,
  clock: clockOf(layer, frame.seconds),
  ...(layer.source.kind === "text" && { channels: layer.channels }),
});

/** The paths of everything a scene registered, by what it registered. */
const registeredPaths = new WeakMap<Registration, ReadonlySet<string>>();

function pathsOf(registration: Registration): ReadonlySet<string> {
  let paths = registeredPaths.get(registration);
  if (!paths) {
    paths = new Set(
      registration.objects.flatMap(({ id, properties }) =>
        properties.map(({ path }) => objectPath(id, path)),
      ),
    );
    registeredPaths.set(registration, paths);
  }
  return paths;
}

/**
 * The property a handle of a code object binds, as the clip has it: the description says where its
 * keys are, which can be a path the property or its object went by before. Such a path is only this
 * property's as long as no property that is registered now has it: a handle never writes the keys of
 * another object. Registered and described properties come in the same order.
 */
function specFor(
  registration: Registration,
  registered: ObjectDescriptor,
  described: ObjectDescriptor,
  bind: string,
): PropertySpec | undefined {
  const index = registered.properties.findIndex(({ path }) => path === bind);
  const property = registered.properties[index];
  const spec = described.properties[index];
  if (!property || !spec) return undefined;
  if (spec.path === objectPath(registered.id, bind)) return spec;
  const names = [bind, ...(property.aliases ?? [])];
  const before = [
    ...names.slice(1).map((name) => objectPath(registered.id, name)),
    ...(registered.aliases ?? []).flatMap((was) => names.map((name) => objectPath(was, name))),
  ];
  return before.includes(spec.path) && !pathsOf(registration).has(spec.path) ? spec : undefined;
}

/** The most frames one change looks at: eleven minutes of a clip at 30 frames a second. */
const MAX_FRAMES = 20000;

/** The frames of the timeline that show a clip, from one reading of its clock to another. */
function framesOf(clip: ClipState, rate: FrameRate, from: number, to: number): FrameMoment[] {
  const start = clipStart(clip);
  const end = clipEnd(clip);
  const offset = clipOffset(clip);
  const startSeconds = toSeconds(start);
  const shift = startSeconds - toSeconds(offset);
  const first = Math.max(from + shift, startSeconds);
  const last = Math.min(to + shift, toSeconds(end));
  if (!(last >= first)) return [];
  const frames: FrameMoment[] = [];
  const firstFrame = Math.max(Math.ceil(first * rate.fps - 1e-6), 0);
  const lastFrame = Math.min(Math.floor(last * rate.fps + 1e-6), firstFrame + MAX_FRAMES);
  for (let frame = firstFrame; frame <= lastFrame; frame += 1) {
    const moment = frameTime(frame, rate);
    if (compare(moment, start) < 0 || compare(moment, end) >= 0) continue;
    const clock = add(offset, subtract(moment, start));
    frames.push({ time: formatTime(clock), clock: toSeconds(clock) });
  }
  return frames;
}
