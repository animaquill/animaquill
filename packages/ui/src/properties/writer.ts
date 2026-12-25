import {
  CommandError,
  FONT_PROPERTIES,
  applyEdit,
  clipStart,
  editContextOf,
  effectiveProperties,
  entryOf,
  fontsMissing,
  hasAutoTangents,
  objectsOf,
  valueWithout,
  withAutoTangents,
  type ClipDescription,
  type ClipState,
  type ClipPropertyEdit,
  type CommandCall,
  type CommandFailure,
  type ObjectRef,
  type ProjectStore,
} from "@animaquill/core";
import {
  BUILT_IN_PROPERTIES,
  isAnimation,
  parseTime,
  subtract,
  toSeconds,
  type Key,
  type ObjectDescriptor,
  type PropertySpec,
  type PropertyValue,
  type Value,
} from "@animaquill/schema";
import { spread } from "../text/spread.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { ProjectSession } from "../workbench/session.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { clampedFrame } from "./inspect.ts";
import type { PreviewedValues, TrialSession } from "./trial.ts";
import { objectOfClip, ownerOf, standsFor, withTrackClips } from "../mixer/track-clip.ts";
import { sizeFor, type SizeOfText } from "./inspect.ts";

export type { PreviewedValues } from "./trial.ts";

export interface PropertyWriterMessages {
  commandFailed(failure: CommandFailure): void;
  /** Nothing gets written while people compare with what is saved. */
  comparing(): void;
  /** Runs commands that can start to use a font, whose file may have to come first. */
  runFonts?(calls: readonly CommandCall[]): void;
}

const NOTHING: PreviewedValues = new Map();
const NO_CLIPS: ReadonlySet<string> = new Set();

const isFontPath = (path: string) => FONT_PROPERTIES.some((one) => one === path);

/**
 * Whether edits can have a scene start to use another font, by its name or by the theme that has
 * it: those of its parameters, apart from numbers.
 */
const canBringFonts = (edits: readonly ClipPropertyEdit[]) =>
  edits.some(
    (edit) =>
      edit.path.startsWith("param.") && !("value" in edit && typeof edit.value === "number"),
  );

function startsFont(store: ProjectStore, calls: readonly CommandCall[]): boolean {
  const tried = store.executeBatch(calls, { dryRun: true });
  return tried.ok && fontsMissing(store.getState(), tried.state).length > 0;
}

/**
 * Whether keys on a property do something in this version. The pitch of sound takes only one value
 * yet (see the problems of the project), so recording writes it as a value; the volume and the pan
 * of sound take keys.
 */
export const keysTakeEffect = (path: string): boolean =>
  !path.startsWith("audio.") || path === "audio.volume" || path === "audio.pan";

/** Where a property is described, among the objects of a clip. */
function specIn(objects: readonly ObjectDescriptor[], path: string): PropertySpec | undefined {
  for (const object of objects) {
    const spec = object.properties.find((one) => one.path === path);
    if (spec) return spec;
  }
  return undefined;
}

/** Whether an edit can bring in keys whose handles the editor works out. */
const bringsAutoKeys = (edit: ClipPropertyEdit) =>
  (edit.op === "putKeys" && edit.keys.some((key) => key.tangent === "auto")) ||
  (edit.op === "set" && hasAutoTangents(edit.value));

/** A value with the handles of its automatic keys worked out, as they have to be after a change. */
const withAuto = (value: PropertyValue | undefined) =>
  value !== undefined && isAnimation(value) ? withAutoTangents(value) : value;

/** The keys whose handles come out differently once they are worked out again. */
function autoKeysOf(value: PropertyValue | undefined): Key[] {
  if (value === undefined || !isAnimation(value)) return [];
  const worked = withAutoTangents(value);
  return worked === value ? [] : worked.keys.filter((key, index) => key !== value.keys[index]);
}

/** What a drag shows, on top of what is being tried. */
function withDragged(tried: PreviewedValues, dragged: PreviewedValues): PreviewedValues {
  const values = new Map(tried);
  for (const [clip, moving] of dragged) {
    values.set(clip, new Map([...(tried.get(clip) ?? []), ...moving]));
  }
  return values;
}

/** A property of a clip, or of the clip of a track, see `withTrackClip`. */
export interface PropertyOf {
  readonly clip: string;
  readonly spec: PropertySpec;
}

/**
 * The one way from a control to a property, for whatever people turn or drag. A value that is still
 * moving only reaches the picture, and it becomes one step when it stops, so one drag is one step to
 * undo. That step goes to what people are trying out, or straight into the project when they do not
 * want to try things first.
 */
export class PropertyWriter {
  readonly #session: ProjectSession;
  readonly #timeline: TimelineEditor;
  readonly #trials: TrialSession;
  readonly #messages: PropertyWriterMessages;
  readonly #describe: ((clip: ClipState) => ClipDescription | undefined) | undefined;
  readonly #sizeOfText: SizeOfText | undefined;
  readonly #follow:
    ((timeline: string, edits: readonly ClipPropertyEdit[]) => readonly CommandCall[]) | undefined;
  readonly #emitter = new Emitter();
  readonly #recordingEmitter = new Emitter();
  #recording = false;
  #dragged = NOTHING;
  #previewed = NOTHING;
  /** Whether what is dragged is dragged on the picture, see `getOnPicture`. */
  #onPicture = false;
  #lastProperties: readonly PropertyOf[] = [];
  #entered: readonly PropertyOf[] = [];

  constructor(
    session: ProjectSession,
    timeline: TimelineEditor,
    trials: TrialSession,
    messages: PropertyWriterMessages,
    /** What clips offer beyond what the editor knows by itself, for the value a property starts from. */
    describe?: (clip: ClipState) => ClipDescription | undefined,
    sizeOfText?: SizeOfText,
    /** What else changes in the same step, such as the name of a clip that shows another thing. */
    follow?: (timeline: string, edits: readonly ClipPropertyEdit[]) => readonly CommandCall[],
  ) {
    this.#session = session;
    this.#timeline = timeline;
    this.#trials = trials;
    this.#messages = messages;
    this.#describe = describe;
    this.#sizeOfText = sizeOfText;
    this.#follow = follow;
    // Another project starts without recording, as a new window does: nobody meant keys there yet.
    let store = session.store;
    session.subscribe(() => {
      if (session.store === store) return;
      store = session.store;
      this.setRecording(false);
    });
    trials.subscribe(this.#refresh);
    // A key for keyframes is about what is selected: another selection forgets the property.
    timeline.subscribe(() => {
      if (this.#lastProperties.length === 0) return;
      const { selection, track } = timeline.getSnapshot();
      const selected = this.#lastProperties.filter(({ clip }) => {
        const ofTrack = standsFor(clip);
        return ofTrack === undefined ? selection.has(clip) : ofTrack === track;
      });
      if (selected.length < this.#lastProperties.length) this.#lastProperties = selected;
    });
  }

  subscribe = this.#emitter.subscribe;

  /**
   * Automatic keys: while this is on, a change to a property without keys animates it, from what it
   * was at the first frame of its clip to what it is now at the playhead. It belongs to this window
   * and starts off every time, since forgetting that it is on costs more than turning it on again.
   */
  getRecording = (): boolean => this.#recording;

  subscribeRecording = this.#recordingEmitter.subscribe;

  setRecording(on: boolean): void {
    if (on === this.#recording) return;
    this.#recording = on;
    this.#recordingEmitter.emit();
  }

  toggleRecording(): void {
    this.setRecording(!this.#recording);
  }

  getPreviewed = (): PreviewedValues => this.#previewed;

  /**
   * The same, while people move something on the picture, for the numbers of it to go along: see
   * `lookWith`. Nothing at other times: a control that is turned says itself how far it is, and goes
   * from what was there before.
   */
  getOnPicture = (): PreviewedValues => (this.#onPicture ? this.#previewed : NOTHING);

  /**
   * The clips that show a property people have in their hand right now, those of a track with it as
   * well. Not where they only try a value out, which stays while they do other things.
   */
  draggedOn(path: string): ReadonlySet<string> {
    const held = new Map(
      [...this.#dragged].flatMap(([id, values]) =>
        values.has(path) ? [[id, new Map([[path, values.get(path)]])] as const] : [],
      ),
    );
    if (held.size === 0) return NO_CLIPS;
    return new Set(spread(this.#timeline.model, held, this.#timeline.shownFrame).keys());
  }

  /** Takes note of the property people work with, in the properties or the keyframes. */
  noteProperty(clip: string, spec: PropertySpec): void {
    this.#lastProperties = [{ clip, spec }];
  }

  /** The same for a row that is about several: two numbers of one thing, or several clips. */
  noteProperties(properties: readonly PropertyOf[]): void {
    this.#lastProperties = properties;
  }

  /** The property people worked with last, which a key for keyframes is about. */
  get lastProperty(): PropertyOf | undefined {
    return this.#lastProperties[0];
  }

  get lastProperties(): readonly PropertyOf[] {
    return this.#lastProperties;
  }

  /**
   * The keyboard is in the row of some properties, in the properties or the keyframes. Other than
   * for `lastProperties`, that ends once it leaves the row.
   */
  enter(properties: readonly PropertyOf[]): void {
    this.#lastProperties = properties;
    this.#entered = properties;
  }

  /** The keyboard left the row of these: another row can have it already. */
  leave(properties: readonly PropertyOf[]): void {
    if (this.#entered === properties) this.#entered = [];
  }

  /** The properties of the row that people are in right now. */
  get enteredProperties(): readonly PropertyOf[] {
    return this.#entered;
  }

  #refresh = (): void => {
    const tried = this.#trials.getValues();
    const previewed =
      this.#dragged.size === 0
        ? tried
        : spread(
            this.#timeline.model,
            withDragged(tried, this.#dragged),
            this.#timeline.shownFrame,
          );
    if (previewed === this.#previewed) return;
    this.#previewed = previewed;
    this.#emitter.emit();
  };

  /** A clip of the timeline, or the clip of a track of sound: see `withTrackClip`. */
  #clipOf(id: string): ClipState | undefined {
    const model = this.#timeline.model;
    if (!model) return undefined;
    if (standsFor(id) === undefined) return model.state.clips[id];
    return withTrackClips(model).boxes.get(id)?.clip;
  }

  /** What an edit starts from: the value people see. */
  #shown(clip: ClipState, path: string): PropertyValue | undefined {
    return entryOf(effectiveProperties(this.#trials.look?.apply(clip) ?? clip), path);
  }

  #contextOf(clip: ClipState, path: string) {
    const track = this.#timeline.model?.rowOfClip.get(clip.id)?.track;
    return editContextOf(this.#session.store?.getState(), clip, path, track);
  }

  /**
   * Takes the playhead to the nearest frame of the clip, where a value that goes to a key is written:
   * away from it, nobody would see what they change. A value without keys is the same everywhere, so
   * the playhead stays, as it does on any of several clips that get keys.
   */
  #goToKeys(edits: readonly ClipPropertyEdit[]): void {
    const model = this.#timeline.model;
    if (!model) return;
    // At its end the timeline shows its last frame, which is where the key goes.
    const frame = this.#timeline.shownFrame;
    const seen = new Set<string>();
    let nearest: number | undefined;
    for (const { op, path, owner } of edits) {
      if (op !== "write" || seen.has(owner.clip)) continue;
      const clip = this.#clipOf(owner.clip);
      const shown = clip && this.#shown(clip, path);
      const keys =
        (this.#recording && keysTakeEffect(path)) || (shown !== undefined && isAnimation(shown));
      if (!clip || !keys) continue;
      seen.add(owner.clip);
      const there = clampedFrame(clip, model, frame);
      if (there === frame) return;
      if (nearest === undefined || Math.abs(there - frame) < Math.abs(nearest - frame)) {
        nearest = there;
      }
    }
    if (nearest !== undefined) this.#timeline.seek(nearest);
  }

  /**
   * Shows what these edits would do, instead of what they showed so far. What moves things on the
   * picture itself says so, see `getOnPicture`.
   */
  preview(asked: readonly ClipPropertyEdit[], from: "control" | "picture" = "control"): void {
    this.#goToKeys(asked);
    const edits = this.recorded(asked);
    const previewed = new Map<string, Map<string, PropertyValue | undefined>>();
    for (const edit of edits) {
      const { path, owner } = edit;
      const clip = this.#clipOf(owner.clip);
      if (!clip) continue;
      const values = previewed.get(clip.id) ?? new Map<string, PropertyValue | undefined>();
      previewed.set(clip.id, values);
      const before = values.has(path) ? values.get(path) : this.#shown(clip, path);
      try {
        values.set(path, applyEdit(before, edit, this.#contextOf(clip, path)));
      } catch (error) {
        // Somebody else took that key away. The command says so if it comes to that.
        if (!(error instanceof CommandError)) throw error;
      }
    }
    // Automatic handles follow what moved around them, as they do once this is written.
    for (const values of previewed.values()) {
      for (const [path, value] of values) {
        const worked = withAuto(value);
        if (worked !== value) values.set(path, worked);
      }
    }
    this.#dragged = previewed;
    this.#onPicture = from === "picture";
    this.#refresh();
  }

  /**
   * What works out the handles of automatic keys again after some edits: the editor keeps them
   * smooth, whatever changed around them. Only properties that have such keys cost anything.
   */
  #autoEdits(edits: readonly ClipPropertyEdit[]): readonly ClipPropertyEdit[] {
    const byProperty = new Map<string, ClipPropertyEdit[]>();
    for (const edit of edits) {
      const id = `${edit.owner.clip} ${edit.path}`;
      const own = byProperty.get(id);
      if (own) own.push(edit);
      else byProperty.set(id, [edit]);
    }
    const extra: ClipPropertyEdit[] = [];
    for (const own of byProperty.values()) {
      const [{ owner, path }] = own as [ClipPropertyEdit];
      const clip = this.#clipOf(owner.clip);
      if (!clip) continue;
      const before = this.#shown(clip, path);
      if (!hasAutoTangents(before) && !own.some(bringsAutoKeys)) continue;
      let after = before;
      try {
        for (const edit of own) after = applyEdit(after, edit, this.#contextOf(clip, path));
      } catch (error) {
        if (!(error instanceof CommandError)) throw error;
        continue;
      }
      const keys = autoKeysOf(after);
      if (keys.length > 0) extra.push({ owner, path, op: "putKeys", keys });
    }
    return extra;
  }

  /**
   * What edits come to while recording: a value written to a property without keys becomes a key at
   * the playhead, and one at the first frame of the clip with what was there, unless that is where the
   * playhead is. Everything else, and everything while not recording, stays exactly as asked.
   */
  recorded(edits: readonly ClipPropertyEdit[]): readonly ClipPropertyEdit[] {
    if (!this.#recording || !edits.some(({ op }) => op === "write")) return edits;
    // What a property has come to so far in these edits, as one can write it twice.
    const sofar = new Map<string, PropertyValue | undefined>();
    const recorded: ClipPropertyEdit[] = [];
    for (const edit of edits) {
      const { owner, path } = edit;
      const clip = this.#clipOf(owner.clip);
      if (!clip) {
        recorded.push(edit);
        continue;
      }
      const id = `${clip.id} ${path}`;
      const before = sofar.has(id) ? sofar.get(id) : this.#shown(clip, path);
      const own =
        edit.op === "write" &&
        keysTakeEffect(path) &&
        !(before !== undefined && isAnimation(before))
          ? this.#firstKeys(clip, edit, before)
          : [edit];
      recorded.push(...own);
      let after = before;
      try {
        for (const one of own) after = applyEdit(after, one, this.#contextOf(clip, path));
      } catch (error) {
        if (!(error instanceof CommandError)) throw error;
      }
      sofar.set(id, after);
    }
    return recorded;
  }

  /** The keys a value written to a property without keys comes to while recording. */
  #firstKeys(
    clip: ClipState,
    edit: Extract<ClipPropertyEdit, { op: "write" }>,
    before: PropertyValue | undefined,
  ): readonly ClipPropertyEdit[] {
    const { owner, path, time, value } = edit;
    const was = before ?? this.#valueWithout(clip, path);
    // Nothing changes, as when a box that follows its media gets the size it has: no animation.
    if (was !== undefined && JSON.stringify(was) === JSON.stringify(value)) return [edit];
    const atPlayhead: ClipPropertyEdit = { owner, path, op: "setKey", time, value };
    const first = clip.offset ?? "0";
    // The first frame of a clip that does not start on a frame comes a little after its start.
    const rate = this.#timeline.model?.rate.fps;
    const after = toSeconds(subtract(parseTime(time), parseTime(first)));
    const onFirstFrame = rate === undefined ? after === 0 : after < 1 / rate - 1e-9;
    if (was === undefined || onFirstFrame) return [atPlayhead];
    return [{ owner, path, op: "setKey", time: first, value: was as Value }, atPlayhead];
  }

  /** What a property without a value of its own comes to: its track's, its default, or what it follows. */
  #valueWithout(clip: ClipState, path: string): Value | undefined {
    const state = this.#session.store?.getState();
    if (!state) return undefined;
    const spec =
      specIn(this.#describe?.(clip)?.objects ?? objectsOf(clip), path) ?? BUILT_IN_PROPERTIES[path];
    const track = this.#timeline.model?.rowOfClip.get(clip.id)?.track;
    const start = toSeconds(clipStart(clip));
    const size = spec && sizeFor(clip, spec, this.#sizeOfText);
    return spec && valueWithout(state, clip, spec, start, undefined, track, size);
  }

  /**
   * What a drag shows values of that are not written yet, which AI waits for people to let go of:
   * clips, tracks of sound and, for the master, the timeline.
   */
  get heldObjects(): readonly ObjectRef[] {
    const timeline = this.#timeline.model?.id;
    if (this.#dragged.size === 0 || timeline === undefined) return [];
    return [...this.#dragged.keys()].map((id) => objectOfClip(id, timeline));
  }

  /** Goes back to showing what was there before the drag. */
  cancel(): void {
    this.#onPicture = false;
    if (this.#dragged.size === 0) return;
    this.#dragged = NOTHING;
    this.#refresh();
  }

  /**
   * Makes edits one step. The preview ends after that, so that what was shown is replaced by the
   * same thing and the old value does not flash up in between.
   */
  commit(edits: readonly ClipPropertyEdit[]): boolean {
    // What people see then is what is saved, which an edit would go on top of. Controls know that,
    // and this is for whatever comes along that does not.
    if (this.#trials.getSnapshot().comparing) {
      this.#messages.comparing();
      this.cancel();
      return false;
    }
    this.#goToKeys(edits);
    const recorded = this.recorded(edits);
    const all = [...recorded, ...this.#autoEdits(recorded)];
    const done = this.#trials.takesEdits ? this.#tryOut(all) : this.#writeNow(all);
    this.cancel();
    return done;
  }

  /** Trying out is for clips: a track is written at once, which is a step of its own then. */
  #tryOut(edits: readonly ClipPropertyEdit[]): boolean {
    const ofTracks = edits.filter(({ owner }) => standsFor(owner.clip) !== undefined);
    if (ofTracks.length === 0) return this.#trials.write(edits);
    const ofClips = edits.filter((edit) => !ofTracks.includes(edit));
    return this.#writeNow(ofTracks) && (ofClips.length === 0 || this.#trials.write(ofClips));
  }

  /**
   * What a diamond does, which is about the frame people look at: the playhead goes there first where
   * it has to. The keys that are there already are what it finds then, so there can be no edits.
   */
  commitAt(away: number | undefined, edits: readonly ClipPropertyEdit[]): void {
    if (away !== undefined) this.#timeline.seek(away);
    if (edits.length > 0) this.commit(edits);
  }

  #writeNow(edits: readonly ClipPropertyEdit[]): boolean {
    const store = this.#session.store;
    const timeline = this.#timeline.model?.id;
    if (!store || timeline === undefined || edits.length === 0) return false;
    const owned = edits.map((edit) => ({ ...edit, owner: ownerOf(edit.owner.clip) }));
    const call = { type: "property.edit", params: { timeline, edits: owned } } as const;
    const more = this.#follow?.(timeline, edits) ?? [];
    const calls = [call, ...more];
    const { runFonts } = this.#messages;
    const asksFont =
      runFonts !== undefined &&
      (edits.some(({ path }) => isFontPath(path)) ||
        (canBringFonts(edits) && startsFont(store, calls)));
    if (asksFont) {
      runFonts(calls);
      return true;
    }
    const result = more.length > 0 ? store.executeBatch(calls) : store.execute(call);
    if (!result.ok) this.#messages.commandFailed(result.error);
    return result.ok;
  }
}
