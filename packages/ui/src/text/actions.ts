import {
  TEXT_LENGTH,
  entryOf,
  formatOf,
  inherited,
  isCaption,
  sameLook,
  textAreaOf,
  textContentOf,
  textMotionFor,
  textStyleOf,
  trackForText,
  TEXT_STYLE_NAMES,
  type ClipState,
  type CommandCall,
  type CommandResult,
  type Point,
  type ProjectState,
  type ProjectStore,
  type TextAddParams,
  type TextStyleName,
} from "@animaquill/core";
import {
  add,
  compare,
  formatTime,
  newId,
  parseTime,
  subtract,
  toSeconds,
  type Properties,
  type Transition,
} from "@animaquill/schema";
import type { MotionEdge } from "./MotionGrid.tsx";
import { frameAt, frameTime, type FrameRate } from "../timeline/frames.ts";
import type { CaptionScope, TimelineEditor } from "../timeline/editor.ts";
import type { TimelineModel } from "../timeline/model.ts";
import type { ActionRegistry } from "../workbench/actions.ts";

/** How long a caption stays that people add by hand. */
const CAPTION_LENGTH = "3";

/** As long as captions are, for how long a motion of all of them takes. */
const USUAL_CAPTION = "一条字幕差不多这么长";

/** Whether a track of captions can say this for all of them. */
const isTrackLook = (path: string): boolean => /^(?:text|transform)\.|^opacity$/u.test(path);

/** Whether a caption says something about its look itself. */
export const hasOwnLook = ({ enter, exit, properties = {} }: ClipState): boolean =>
  (enter ?? exit) !== undefined || Object.keys(properties).some(isTrackLook);

/** The first frame that is not before a time. */
const frameFrom = (time: ReturnType<typeof parseTime>, rate: FrameRate) =>
  Math.ceil(toSeconds(time) * rate.fps - 1e-6);

/** What a click on a style is about. */
export interface TextTarget {
  /** Texts, and captions one by one. */
  readonly clips: readonly string[];
  /** Tracks of captions, for all of their captions. */
  readonly tracks: readonly string[];
  /** Something is selected that could change if its track were not locked. */
  readonly locked: boolean;
}

export const NO_TARGET: TextTarget = { clips: [], tracks: [], locked: false };

/**
 * The texts and the tracks of captions that a change of the look is about: what is selected, where
 * a caption stands for all of its track unless people chose to change only that one.
 */
export function textTarget(
  model: TimelineModel | undefined,
  selection: Iterable<string>,
  track: string | undefined,
  scope: CaptionScope,
): TextTarget {
  if (!model) return NO_TARGET;
  const clips: string[] = [];
  const tracks = new Set<string>();
  let locked = false;
  const row = track === undefined ? undefined : model.rows.find(({ id }) => id === track);
  if (row?.track.kind === "caption") {
    if (row.track.locked) locked = true;
    else tracks.add(row.id);
  }
  for (const id of selection) {
    const box = model.boxes.get(id);
    const home = model.rowOfClip.get(id);
    if (box?.clip.source.kind !== "text" || !home) continue;
    if (home.track.locked) locked = true;
    else if (isCaption(model.state, box.clip) && scope === "track") tracks.add(home.id);
    else clips.push(id);
  }
  return { clips, tracks: [...tracks], locked: locked && clips.length + tracks.size === 0 };
}

/** Whether a click on a style changes something that is there, instead of adding a text. */
export const hasTarget = ({ clips, tracks }: TextTarget): boolean =>
  clips.length + tracks.length > 0;

/** The style that what is selected has, as it came: nothing where it has another look, or several. */
export function styleOf(
  state: ProjectState,
  timeline: string,
  { clips, tracks }: TextTarget,
): TextStyleName | undefined {
  const now = state.timelines[timeline];
  if (!now) return undefined;
  const looks = [
    ...tracks.map((id) => (now.tracks[id] as { readonly properties?: object }).properties ?? {}),
    ...clips.flatMap((id) => {
      const clip = now.clips[id];
      return clip ? [inherited(clip, now.tracks[clip.track]).properties] : [];
    }),
  ] as readonly Properties[];
  if (looks.length === 0) return undefined;
  return TEXT_STYLE_NAMES.find((name) => {
    const style = textStyleOf(state, name);
    return looks.every((look) => sameLook(look, style));
  });
}

/** What puts the middle of a text at a point of the world, in whole units. */
function placedAt(state: ProjectState, at: Point): Pick<TextAddParams, "place" | "properties"> {
  const format = formatOf(state);
  if (!format) return {};
  const { left, right, top, bottom } = textAreaOf(format);
  const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
  return {
    place: "center",
    properties: {
      "transform.x": Math.round(at.x - middle.x),
      "transform.y": Math.round(at.y - middle.y),
    },
  };
}

export interface TextActionsOptions {
  readonly timeline: TimelineEditor;
  readonly store: () => ProjectStore | undefined;
  /** Runs commands as one step, with the fonts they start to use. */
  readonly run: (
    store: ProjectStore,
    calls: readonly CommandCall[],
  ) => Promise<CommandResult | undefined>;
  readonly failed: (failure: Extract<CommandResult, { ok: false }>["error"]) => void;
  /** Has people type in a text that just came, with what it says selected. */
  readonly type: (clip: string) => void;
}

/** Adding texts and giving them another look, for the text tab, keys and menus alike. */
export class TextActions {
  readonly #options: TextActionsOptions;

  constructor(options: TextActionsOptions) {
    this.#options = options;
  }

  #copied: string | undefined;

  /** The captions on the tracks of a target. */
  #on({ tracks }: TextTarget): readonly string[] {
    const rows = this.#options.timeline.model?.rows ?? [];
    return rows.flatMap(({ id, clips }) => (tracks.includes(id) ? clips.map((box) => box.id) : []));
  }

  /** What a click on a style is about right now. */
  get target(): TextTarget {
    const { model, selection, track, captionScope } = this.#options.timeline.getSnapshot();
    return textTarget(model, selection, track, captionScope);
  }

  /**
   * Takes the playhead to where a text stands still, where it is coming or going right now: people
   * would look at a text they cannot see. A caption stands for the ones of its track.
   */
  #showWhole(clips: readonly string[]): void {
    const { timeline } = this.#options;
    const { model, playing } = timeline.getSnapshot();
    if (!model || playing) return;
    const now = frameTime(timeline.frame, model.rate);
    for (const id of clips) {
      const clip = model.state.clips[id];
      if (!clip) continue;
      const start = parseTime(clip.start);
      const end = add(start, parseTime(clip.duration));
      if (compare(now, start) < 0 || compare(now, end) >= 0) continue;
      const { enter, exit } = inherited(clip, model.state.tracks[clip.track]);
      const from = add(start, parseTime(enter?.duration ?? "0"));
      const to = subtract(end, parseTime(exit?.duration ?? "0"));
      const last = Math.ceil(toSeconds(to) * model.rate.fps - 1e-6) - 1;
      const frame = compare(now, from) < 0 ? frameFrom(from, model.rate) : timeline.frame;
      const still = Math.max(Math.min(frame, last), frameAt(toSeconds(start), model.rate));
      if (still !== timeline.frame) timeline.seek(still);
      return;
    }
  }

  /** Runs commands, says why where they fail, and resolves to whether they went through. */
  async run(calls: readonly CommandCall[]): Promise<boolean> {
    const store = this.#options.store();
    if (!store) return false;
    const result = await this.#options.run(store, calls);
    if (result && !result.ok) this.#options.failed(result.error);
    return result?.ok === true;
  }

  /** Runs what puts texts there, and goes on once they are. */
  runTexts(calls: readonly CommandCall[], then?: () => void): void {
    void this.run(calls).then((done) => {
      if (done) then?.();
    });
  }

  /**
   * Adds a text at the playhead, in front of everything, selects it and has people type. Locked
   * tracks stay as they are: then it goes on a new one. With a place, its middle is there: a point
   * of the world.
   */
  async add(text: string, style?: TextStyleName, at?: Point): Promise<string | undefined> {
    const { timeline } = this.#options;
    const { model } = timeline;
    if (!model) return undefined;
    const state = this.#options.store()?.getState();
    const from = frameTime(timeline.frame, model.rate);
    const id = newId("clip");
    const start = formatTime(from);
    const span = { from, to: add(from, parseTime(TEXT_LENGTH)) };
    const isLocked = (track: string) => model.state.tracks[track]?.locked === true;
    const free = trackForText(model.state, span, isLocked);
    const track = free ?? newId("track");
    const added = await this.run([
      ...(free === undefined
        ? [{ type: "track.add", params: { timeline: model.id, id: track, kind: "video" } }]
        : []),
      {
        type: "text.add",
        params: {
          timeline: model.id,
          id,
          text,
          start,
          track,
          ...(style && { style }),
          ...(at && state && placedAt(state, at)),
        },
      },
    ]);
    if (!added) return undefined;
    timeline.showNew([id]);
    this.#showWhole([id]);
    this.#options.type(id);
    return id;
  }

  /**
   * A click on a style of captions with nothing selected: the captions of the timeline get it, and
   * without any a first one comes at the playhead, on a track that has the style.
   */
  async addCaption(text: string, style: TextStyleName): Promise<string | undefined> {
    const { timeline } = this.#options;
    const { model } = timeline;
    if (!model) return undefined;
    const id = newId("clip");
    const track = newId("track");
    const added = await this.run([
      { type: "track.add", params: { timeline: model.id, id: track, kind: "caption" } },
      { type: "text.style", params: { timeline: model.id, track, style } },
      {
        type: "clip.add",
        params: {
          timeline: model.id,
          id,
          track,
          start: formatTime(frameTime(timeline.frame, model.rate)),
          duration: CAPTION_LENGTH,
          source: { kind: "text", text },
        },
      },
    ]);
    if (!added) return undefined;
    timeline.showNew([id]);
    this.#showWhole([id]);
    this.#options.type(id);
    return id;
  }

  /**
   * Has texts come or go another way, or not at all, as long as what they say needs and as their
   * clips have room for. A caption by itself then no longer does what its track does.
   */
  setMotion(target: TextTarget, edge: MotionEdge, type: string | undefined): Promise<boolean> {
    return this.#putMotion(target, edge, (text) =>
      type === undefined ? null : textMotionFor(type, text),
    );
  }

  /** Has texts take another time to come or go, in the way they do. */
  setMotionLength(target: TextTarget, edge: MotionEdge, duration: string): Promise<boolean> {
    return this.#putMotion(target, edge, (_, now) => (now ? { ...now, duration } : undefined));
  }

  async #putMotion(
    { clips, tracks }: TextTarget,
    edge: MotionEdge,
    /** Nothing leaves a text as it is, and null takes the motion away. */
    motion: (text: string, now: Transition | undefined) => Transition | null | undefined,
  ): Promise<boolean> {
    const { model } = this.#options.timeline;
    const state = this.#options.store()?.getState();
    if (!model || !state) return false;
    const timeline = model.id;
    const calls: CommandCall[] = [];
    for (const id of clips) {
      const clip = model.state.clips[id];
      if (!clip) continue;
      const track = model.state.tracks[clip.track];
      const seen = inherited(clip, track);
      const wanted = motion(textContentOf(state, clip).text, seen[edge]);
      if (wanted === undefined) continue;
      const other = clip[edge === "enter" ? "exit" : "enter"];
      const room = subtract(parseTime(clip.duration), parseTime(other?.duration ?? "0"));
      const fits = wanted === null || compare(parseTime(wanted.duration), room) <= 0;
      const next = fits ? wanted : { ...wanted, duration: formatTime(room) };
      calls.push({ type: "clip.setTransition", params: { timeline, clip: id, [edge]: next } });
      if (!isCaption(model.state, clip)) continue;
      // Without one of its own a caption does what its track says, unless it says not to.
      const path = `text.${edge}`;
      const said = entryOf(clip.properties ?? {}, path);
      const edit =
        wanted === null ? { op: "set", value: "none" } : said !== undefined && { op: "clear" };
      if (edit) {
        const edits = [{ owner: { clip: id }, path, ...edit }];
        calls.push({ type: "property.edit", params: { timeline, edits } });
      }
    }
    for (const id of tracks) {
      const row = model.rows.find((one) => one.id === id);
      if (row?.track.kind !== "caption") continue;
      const [first] = row.clips;
      const text = first ? textContentOf(state, first.clip).text : USUAL_CAPTION;
      const wanted = motion(text, row.track[edge]);
      if (wanted === undefined) continue;
      calls.push({
        type: "track.update",
        params: { timeline, track: id, changes: { [edge]: wanted } },
      });
    }
    if (calls.length === 0 || !(await this.run(calls))) return false;
    this.#showWhole([...clips, ...this.#on({ clips, tracks, locked: false })]);
    return true;
  }

  /** Has captions look and move as their track says again, in one step. */
  clearOwnLook(clips: readonly string[]): Promise<boolean> {
    const { model } = this.#options.timeline;
    if (!model) return Promise.resolve(false);
    const timeline = model.id;
    const own = clips.flatMap((id) => model.state.clips[id] ?? []);
    const edits = own.flatMap(({ id, properties = {} }) =>
      Object.keys(properties).flatMap((path) =>
        isTrackLook(path) ? [{ owner: { clip: id }, path, op: "clear" }] : [],
      ),
    );
    const moving = own.filter(({ enter, exit }) => enter ?? exit);
    return this.run([
      ...(edits.length > 0 ? [{ type: "property.edit", params: { timeline, edits } }] : []),
      ...moving.map(({ id }) => ({
        type: "clip.setTransition",
        params: { timeline, clip: id, enter: null, exit: null },
      })),
    ]);
  }

  /** The text whose look is copied: undefined for nothing, or where it is not there any more. */
  get copied(): string | undefined {
    const id = this.#copied;
    const clip = id === undefined ? undefined : this.#options.timeline.model?.state.clips[id];
    return clip?.source.kind === "text" ? id : undefined;
  }

  /** The one text selected, whose look can be copied. */
  get copyable(): string | undefined {
    const { model, selection } = this.#options.timeline.getSnapshot();
    const [id, more] = selection;
    if (id === undefined || more !== undefined) return undefined;
    return model?.state.clips[id]?.source.kind === "text" ? id : undefined;
  }

  copyStyle(): void {
    this.#copied = this.copyable ?? this.#copied;
  }

  /** Whether the copied look can go on what is selected. */
  get canPasteStyle(): boolean {
    return this.copied !== undefined && hasTarget(this.target);
  }

  async pasteStyle(): Promise<boolean> {
    const from = this.copied;
    return from !== undefined && (await this.#restyle({ from }, this.target));
  }

  /** Gives what is selected another look, in one step. Resolves to whether it did. */
  restyle(style: TextStyleName, target = this.target): Promise<boolean> {
    return this.#restyle({ style }, target);
  }

  /** Writes what is selected in another font, in one step. Resolves to whether it did. */
  async setFont(family: string): Promise<boolean> {
    const { timeline } = this.#options;
    const { target } = this;
    if (!timeline.model || !hasTarget(target)) return false;
    const owners = [
      ...target.clips.map((clip) => ({ clip })),
      ...target.tracks.map((track) => ({ track })),
    ];
    const edits = owners.map((owner) => ({ owner, path: "text.font", op: "set", value: family }));
    const params = { timeline: timeline.model.id, edits };
    if (!(await this.run([{ type: "property.edit", params }]))) return false;
    this.#changed(target);
    return true;
  }

  #changed(target: TextTarget): void {
    const clips = [...target.clips, ...this.#on(target)];
    this.#options.timeline.flash({ clips: new Set(clips) });
    this.#showWhole(clips);
  }

  async #restyle(
    look: { readonly style: TextStyleName } | { readonly from: string },
    target: TextTarget,
  ): Promise<boolean> {
    const timeline = this.#options.timeline.model?.id;
    if (timeline === undefined || !hasTarget(target)) return false;
    const call = (params: object) => ({
      type: "text.style",
      params: { timeline, ...look, ...params },
    });
    const done = await this.run([
      ...(target.clips.length > 0 ? [call({ clips: target.clips })] : []),
      ...target.tracks.map((track) => call({ track })),
    ]);
    if (done) this.#changed(target);
    return done;
  }
}

/** What of texts has no place of its own in a menu bar: in the command palette, and with keys. */
export function registerTextActions(actions: ActionRegistry, text: TextActions): void {
  actions.register({
    id: "text.copyStyle",
    title: (t) => t("text.command", { action: t("text.copyStyle") }),
    run: () => text.copyStyle(),
    keys: ["mod+alt+c"],
    enabled: () => text.copyable !== undefined,
  });
  actions.register({
    id: "text.pasteStyle",
    title: (t) => t("text.command", { action: t("text.pasteStyle") }),
    run: () => void text.pasteStyle(),
    keys: ["mod+alt+v"],
    enabled: () => text.canPasteStyle,
  });
}
