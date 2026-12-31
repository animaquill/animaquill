import {
  boxOf,
  buildRenderPlan,
  entryOf,
  hashOfText,
  type ClipState,
  type ProjectState,
  type ProjectStore,
  type RenderLayer,
  type RenderPlan,
  type SceneSource,
  type TrackState,
} from "@animaquill/core";
import type { MediaStore } from "@animaquill/host";
import {
  SHEET_GAP,
  failureOf,
  type LookResult,
  type LookSpec,
  sceneKey,
  type SceneStatus,
} from "@animaquill/render";
import { memoryCanvas } from "../graphics/memory.ts";
import { pageGraphics } from "../graphics/page-graphics.ts";
import { auditionPlan } from "../audition/plan.ts";
import { filesOfScene } from "../preview/content.ts";
import { Emitter } from "../workbench/emitter.ts";

/**
 * The pictures that scenes and images show on the timeline. An image is its file, small. A scene has
 * a few moments of itself, rendered as the export renders it, in a compositor nobody sees: only for
 * the clips that show, once people leave the project alone for a moment, and never while they play,
 * drag or export. A scene of the project has them too, by itself, for its card in the assets tab,
 * whether it is on the timeline or not. What was made is kept with the project in this browser, and until a change has a
 * new picture the old one stays.
 *
 * A key says which files a scene is drawn from, not whether they were there and could be read. So a
 * picture without one of them shows, as in the preview, but is not kept, and is made again once the
 * file comes. One whose files changed while it was drawn is not even shown: the scene may have had
 * one that it could not read any more, and nothing else would tell. The compositor is given the very
 * files that this looks at. Were it to get its own, the project may have changed since, and with it
 * where a file is: this would find all of them there, and the compositor draw without one.
 *
 * A scene that hangs costs the page the origin it ran on, see `OriginPool`, and there are few for
 * the preview, exports and AI. Pictures on clips are only a help, so they cost one at most: they all
 * run on the same origin, and after one hung none is rendered any more until the page is new.
 */

/** Pictures side by side, evenly spread over `duration` seconds: of a file, or of a clip. */
export interface ClipStrip {
  readonly image: ImageBitmap;
  readonly count: number;
  readonly duration: number;
  /**
   * What the clock of the clip reads where the first picture begins, where they are of a clip as it
   * goes. Without it, they are of a file from its start on, whatever speed the clip has.
   */
  readonly from?: number;
  /** Pixels between two pictures. */
  readonly gap?: number;
}

/** Sharp on a tall row of a screen with small pixels too, and small enough to keep. */
export const PICTURE_HEIGHT = 96;
const SECONDS_PER_PICTURE = 2.5;
const MOST_PICTURES = 8;

/** How many moments of a scene show: one for every few seconds of a long clip. */
export const pictureCount = (seconds: number): number =>
  Math.min(Math.max(Math.ceil(seconds / SECONDS_PER_PICTURE), 1), MOST_PICTURES);

export const CLIP_PICTURE_TIMING = {
  /** How long nothing changed before scenes are rendered. */
  settleMs: 900,
} as const;

/**
 * How often a scene is tried in a row, when the graphics card goes away each time it is drawn. Its
 * compositor draws it a few times by itself each time already.
 */
const MOST_TRIES = 2;
/** Clips looked at together, to find those that show the same. */
const BATCH = 6;
/** Clips that wait at most: the ones that showed last. */
const WAITING = 400;
/** Strips kept in memory by what they show, and images by file: the ones used last. */
const KEPT = 400;

/** Changes when pictures are made another way: what was kept is made again then. */
const RECIPE = 2;

const storedAs = (clip: string) => `scene-strip-1:${clip}`;

/** Where the clip of a scene by itself has its pictures. No id of a clip has a colon. */
const CARD = "scene:";

export interface ScenePictures {
  look(spec: LookSpec): Promise<LookResult>;
  dispose(): void;
}

export interface ClipPicturesOptions {
  readonly session: {
    readonly store: ProjectStore | undefined;
    subscribe(listener: () => void): () => void;
  };
  /** The timeline on screen, by id. */
  readonly timeline: () => string | undefined;
  /**
   * What this browser keeps of the open project, and the files of its assets: those that `state`
   * has, where it is given, and else those of the project as it is now.
   */
  readonly media: (store: ProjectStore, state?: ProjectState) => Pick<MediaStore, "get" | "put">;
  /**
   * A compositor of its own that nobody sees, for the project as it is in `state`, with one origin
   * for scenes, see `pictureOrigin`. It takes files from `files` and nowhere else, however often it
   * asks for one, and calls `hung` when the origin is lost. Nothing when there is none.
   */
  readonly compositor: (
    state: ProjectState,
    plan: RenderPlan,
    files: (hash: string) => Promise<Blob | undefined>,
    hung: () => void,
  ) => ScenePictures | undefined;
  /** People need the computer, or scenes may not run or draw now: nothing is rendered meanwhile. */
  readonly isBusy: () => boolean;
  /**
   * The preview gets to its first picture, see `PreviewStatus.isComingUp`. Scenes wait for that,
   * and what this browser kept of them shows meanwhile.
   */
  readonly isComingUp?: () => boolean;
  /** How the scenes in the preview are doing, by clip, but for those that are fine. */
  readonly scenes?: () => ReadonlyMap<string, Pick<SceneStatus, "state">>;
  /**
   * Whether a scene runs without anybody asking for it, see `PreviewStatus.runsByItself`. One that
   * does not is left out until it does, and not one that failed.
   */
  readonly runsByItself?: (scene: SceneSource) => boolean;
  /** A scene is about to run, by `sceneKey`: should it take the page down, the next opening knows. */
  readonly starting?: (scene: string) => void;
  /** A small picture of an image file, or undefined when it cannot be read. */
  readonly shrink?: (file: Blob, height: number) => Promise<ImageBitmap | undefined>;
  /** For tests. */
  readonly decode?: (file: Blob) => Promise<ImageBitmap>;
  /** For tests: how often the graphics card went away so far. */
  readonly losses?: () => number;
}

/** A scene as its files are now, whichever clip shows it. */
function sceneOf({ source }: RenderLayer): string {
  const { scene = "", revision = "" } = source as { scene?: string; revision?: string };
  return sceneKey(scene, revision);
}

/** Only what is seen can be hidden. */
const isHiddenTrack = (track: TrackState) => "hidden" in track && track.hidden === true;

const turnedOn = new WeakMap<ClipState, ClipState>();

/** The project with every track and clip of a timeline turned on: people see those there too. */
function allTurnedOn(state: ProjectState, id: string): ProjectState {
  const timeline = entryOf(state.timelines, id);
  if (!timeline) return state;
  const hidden = Object.values(timeline.clips).filter((clip) => clip.hidden);
  if (hidden.length === 0 && !Object.values(timeline.tracks).some(isHiddenTrack)) {
    return state;
  }
  const clips = { ...timeline.clips };
  for (const clip of hidden) {
    // The same object each time: a layer is only worked out again for another one.
    let on = turnedOn.get(clip);
    if (!on) {
      const { hidden: _hidden, ...rest } = clip;
      on = rest;
      turnedOn.set(clip, on);
    }
    clips[clip.id] = on;
  }
  const tracks = Object.fromEntries(
    Object.entries(timeline.tracks).map(([key, track]) => [
      key,
      isHiddenTrack(track) ? { ...track, hidden: false } : track,
    ]),
  );
  return { ...state, timelines: { ...state.timelines, [id]: { ...timeline, clips, tracks } } };
}

/** Only what is about the clip in the picture as a whole: its content in its box, filling it. */
function plain(layer: RenderLayer, plan: RenderPlan, start: number): RenderLayer {
  const box = boxOf(layer, layer.start, undefined, plan.stage);
  const scale = Math.min(
    plan.stage.width / Math.max(box.width, 1),
    plan.stage.height / Math.max(box.height, 1),
  );
  return {
    id: layer.id,
    start,
    end: start + layer.end - layer.start,
    offset: layer.offset,
    source: layer.source,
    fit: layer.fit,
    channels: {
      "transform.width": { kind: "still", value: box.width },
      "transform.height": { kind: "still", value: box.height },
      "transform.scale": { kind: "still", value: scale },
    },
    ...(layer.content && { content: layer.content }),
    ...(layer.time && { time: layer.time }),
  };
}

/** One clip by itself, small, and the moments of it that show. */
export function sheetOf(
  plan: RenderPlan,
  layer: RenderLayer,
): { readonly plan: RenderPlan; readonly moments: readonly number[] } {
  const width = Math.max(1, Math.round((plan.width / plan.height) * PICTURE_HEIGHT));
  const length = layer.end - layer.start;
  const count = pictureCount(length);
  return {
    plan: {
      ...plan,
      width,
      height: PICTURE_HEIGHT,
      camera: {},
      layers: [plain(layer, plan, 0)],
      joins: [],
    },
    moments: Array.from({ length: count }, (_, index) => ((index + 0.5) / count) * length),
  };
}

/** In the browser. What it cannot shrink on its way, such as an SVG, goes over a canvas. */
async function shrinkImage(file: Blob, height: number): Promise<ImageBitmap | undefined> {
  const options = { resizeHeight: height, resizeQuality: "medium" } as const;
  try {
    return await createImageBitmap(file, options);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const ratio = image.naturalWidth / image.naturalHeight || 1;
      const { canvas, context } = memoryCanvas(Math.max(1, Math.round(height * ratio)), height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.transferToImageBitmap();
    } catch {
      return undefined;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Whether a file can still be read: the one a page has cannot once it is written again on the disk. */
const canRead = (file: Blob): Promise<boolean> =>
  file
    .slice(0, 1)
    .arrayBuffer()
    .then(
      () => true,
      () => false,
    );

const canReadAll = async (files: readonly Blob[]): Promise<boolean> =>
  (await Promise.all(files.map(canRead))).every(Boolean);

/** The ones used last, up to a number. What goes is closed. */
class Recent {
  readonly #strips = new Map<string, ClipStrip>();

  get(key: string): ClipStrip | undefined {
    const strip = this.#strips.get(key);
    if (strip) {
      this.#strips.delete(key);
      this.#strips.set(key, strip);
    }
    return strip;
  }

  /** Whether it took the place of another one, which whoever shows that has to hear of at once. */
  set(key: string, strip: ClipStrip): boolean {
    const before = this.#strips.get(key);
    const isAnother = before !== undefined && before.image !== strip.image;
    if (isAnother) before.image.close();
    this.#strips.set(key, strip);
    if (this.#strips.size <= KEPT) return isAnother;
    const [oldest] = this.#strips.keys();
    if (oldest === undefined) return isAnother;
    this.#strips.get(oldest)?.image.close();
    this.#strips.delete(oldest);
    return isAnother;
  }

  clear(): void {
    for (const { image } of this.#strips.values()) image.close();
    this.#strips.clear();
  }
}

export class ClipPictures {
  readonly #options: ClipPicturesOptions;
  readonly #emitter = new Emitter();
  #store: ProjectStore | undefined;
  /** By file. Undefined means it is on its way, or cannot be shown. */
  readonly #images = new Map<string, ClipStrip | undefined>();
  #imageQueue: Promise<void> = Promise.resolve();
  /** What each scene clip shows, by clip: a key of `#made`. */
  readonly #shown = new Map<string, string>();
  readonly #made = new Recent();
  /**
   * Of what is in `#made`, by the same key: what was drawn without some files, and whether one of
   * them came since. It shows until there is another one then.
   */
  readonly #lacking = new Map<string, { readonly files: readonly string[]; came: boolean }>();
  /**
   * Scenes that could not be rendered, by `sceneKey`, and the files they are drawn from. No clip of
   * them is, until they change or one of those files comes.
   */
  readonly #failed = new Map<string, readonly string[]>();
  /**
   * How often the graphics card went away while a scene was drawn for these, by `sceneKey`, since a
   * picture of it came out last.
   */
  readonly #lost = new Map<string, number>();
  /** Scene clips that showed and were not looked at since the project changed last. */
  readonly #waiting = new Map<string, true>();
  readonly #checked = new Set<string>();
  #state: ProjectState | undefined;
  #plan: { readonly state: ProjectState; readonly plan: RenderPlan | undefined } | undefined;
  #layers = new Map<string, RenderLayer>();
  /** The clips of scenes by themselves, by their id here, as they were looked at last. */
  readonly #cards = new Map<string, Subject & { readonly of: ProjectState }>();
  readonly #keys = new WeakMap<RenderLayer, { readonly about: string; readonly key: string }>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Clips came into view since the last picture: what is running stops after what it has. */
  #moving = false;
  #running: Running | undefined;
  /** Clips left out for now, because of how the preview does or their scene in it. */
  readonly #leftOut = new Set<string>();
  /** What the preview said last, and the scenes in it that are not running, by `sceneKey`. */
  #scenes: ReturnType<NonNullable<ClipPicturesOptions["scenes"]>> | undefined;
  readonly #notRunning = new Set<string>();
  /**
   * Scenes the preview had to stop, also when they are out of its sight since, with the clip that
   * showed them last. It is over once one starts `again` there and nothing more is heard of it.
   */
  readonly #stopped = new Map<string, { readonly clip: string; readonly again: boolean }>();
  /** A scene hung here. For as long as the page lives, other projects included. */
  #hung = false;

  constructor(options: ClipPicturesOptions) {
    this.#options = options;
    this.#store = options.session.store;
    options.session.subscribe(() => this.#followSession());
  }

  get #losses(): number {
    return (this.#options.losses ?? (() => pageGraphics.losses))();
  }

  /** Hears when there is something new to show. */
  subscribe = this.#emitter.subscribe;

  /** What a clip shows, as far as it is there. Asking for it is what makes it. */
  stripOf(clip: ClipState): ClipStrip | undefined {
    const { kind } = clip.source;
    if (kind === "image") return this.#imageOf(clip);
    return kind === "scene" ? this.#sceneOf(clip) : undefined;
  }

  /** What a scene looks like by itself, wherever it is used, as a new clip of it would. */
  stripOfScene(scene: string): ClipStrip | undefined {
    return this.#sceneOf({ id: `${CARD}${scene}` });
  }

  /** People went on with something else: what is being rendered stops, and goes on later. */
  giveWay(): void {
    const { isBusy } = this.#options;
    this.#followPreview();
    const running = this.#running;
    if (
      running?.compositor &&
      (isBusy() || (running.scene !== undefined && this.#stopped.has(running.scene)))
    ) {
      running.stopped = true;
      running.compositor.dispose();
    }
    // The last in the row comes first when they are rendered, so this goes backwards to keep it.
    for (const id of [...this.#leftOut].toReversed()) {
      const layer = this.#layers.get(id) ?? this.#cards.get(id)?.layer;
      if (layer && this.#isLeftOut(layer)) continue;
      this.#leftOut.delete(id);
      this.#again(id);
    }
    if (isBusy()) return;
    if (this.#waiting.size > 0) this.#soon();
  }

  /** Looks at a clip once more, when there is time. */
  #again(id: string): void {
    this.#checked.delete(id);
    this.#waiting.set(id, true);
  }

  /**
   * The preview is not there yet, or it found out that a scene hangs, or is about to, or the scene
   * waits for people because it hung or took the page down before: that does not have to happen
   * twice.
   */
  #isLeftOut(layer: RenderLayer): boolean {
    const { isComingUp, runsByItself } = this.#options;
    const scene = sceneOf(layer);
    return (
      isComingUp?.() === true ||
      this.#stopped.has(scene) ||
      this.#notRunning.has(scene) ||
      (layer.source.kind === "scene" && runsByItself?.(layer.source) === false)
    );
  }

  #followPreview(): void {
    const scenes = this.#options.scenes?.();
    const state = this.#store?.getState();
    if (!scenes || !state || scenes === this.#scenes) return;
    this.#scenes = scenes;
    this.#notRunning.clear();
    if (scenes.size > 0) this.#planOf(state);
    const stopped: { scene: string; clip: string }[] = [];
    for (const [clip, { state: how }] of scenes) {
      const layer = this.#layers.get(clip);
      if (!layer) continue;
      const scene = sceneOf(layer);
      this.#notRunning.add(scene);
      if (how === "stopped") stopped.push({ scene, clip });
      else if (this.#stopped.has(scene)) this.#stopped.set(scene, { clip, again: true });
    }
    // One clip of it that stopped counts more than others that start.
    for (const { scene, clip } of stopped) this.#stopped.set(scene, { clip, again: false });
    for (const [scene, { clip, again }] of this.#stopped) {
      if (again && !scenes.has(clip)) this.#stopped.delete(scene);
    }
  }

  /**
   * The file of an asset is there now, or another one than before: what could not be shown, or only
   * without it, is tried again.
   */
  fileCame(hash: string): void {
    this.#running?.came.add(hash);
    const scenes = [...this.#failed].filter(([, files]) => files.includes(hash));
    for (const [scene] of scenes) this.#failed.delete(scene);
    const lacking = [...this.#lacking.values()].filter(({ files }) => files.includes(hash));
    for (const each of lacking) each.came = true;
    const isScene = scenes.length > 0 || lacking.length > 0;
    // Their clips were looked at already.
    if (isScene) this.#checked.clear();
    const isImage = this.#images.get(hash) === undefined && this.#images.delete(hash);
    if (isImage || isScene) this.#emitter.emit();
  }

  #followSession(): void {
    const { store } = this.#options.session;
    if (store === this.#store) return;
    this.#store = store;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#running?.compositor?.dispose();
    // The next one waits for neither: they may be at a large file yet, and nothing comes of them.
    this.#running = undefined;
    this.#imageQueue = Promise.resolve();
    for (const strip of this.#images.values()) strip?.image.close();
    this.#images.clear();
    this.#made.clear();
    this.#shown.clear();
    this.#lacking.clear();
    this.#failed.clear();
    this.#lost.clear();
    this.#waiting.clear();
    this.#checked.clear();
    this.#leftOut.clear();
    this.#notRunning.clear();
    this.#stopped.clear();
    this.#scenes = undefined;
    this.#layers.clear();
    this.#cards.clear();
    this.#state = undefined;
    this.#plan = undefined;
  }

  #imageOf(clip: ClipState): ClipStrip | undefined {
    const store = this.#store;
    const state = store?.getState();
    const { media } = clip.source as { media?: { asset?: string } };
    const hash = media?.asset === undefined ? undefined : state?.assets?.[media.asset]?.hash;
    if (!store || !state || hash === undefined) return undefined;
    if (!this.#images.has(hash)) {
      this.#images.set(hash, undefined);
      this.#imageQueue = this.#imageQueue.then(() => this.#loadImage(store, state, hash));
    }
    return this.#images.get(hash);
  }

  /** Of the project as it was when this was asked for: its turn may only come after a change. */
  async #loadImage(store: ProjectStore, state: ProjectState, hash: string): Promise<void> {
    // It was asked for once more where the file came before its turn, see `fileCame`.
    if (store !== this.#store || this.#images.get(hash)) return;
    try {
      const file = await this.#options.media(store, state).get(hash);
      const image = file && (await (this.#options.shrink ?? shrinkImage)(file, PICTURE_HEIGHT));
      if (!image) return;
      if (store !== this.#store) {
        image.close();
        return;
      }
      this.#images.set(hash, { image, count: 1, duration: 1 });
      this.#emitter.emit();
    } catch (error) {
      // Pictures on clips are a help. The preview says so when an image cannot be read.
      console.warn("No picture of this image", error);
    }
  }

  #sceneOf(clip: Pick<ClipState, "id">): ClipStrip | undefined {
    const state = this.#store?.getState();
    if (state !== this.#state) {
      this.#state = state;
      this.#checked.clear();
      // Once people stop changing it.
      clearTimeout(this.#timer);
      this.#timer = undefined;
      if (this.#waiting.size > 0) this.#soon();
    }
    if (!this.#checked.has(clip.id) && !this.#waiting.has(clip.id)) {
      // Others come into view: once people stop scrolling.
      this.#moving = true;
      clearTimeout(this.#timer);
      this.#timer = undefined;
      this.#waiting.set(clip.id, true);
      if (this.#waiting.size > WAITING) {
        const [longest] = this.#waiting.keys();
        if (longest !== undefined) this.#waiting.delete(longest);
      }
      this.#soon();
    }
    const key = this.#shown.get(clip.id);
    if (key === undefined) return undefined;
    const strip = this.#made.get(key);
    // It went to make room for others: asked for again, it comes back.
    if (!strip) {
      this.#shown.delete(clip.id);
      this.#checked.delete(clip.id);
    }
    return strip;
  }

  #soon(): void {
    if (this.#timer !== undefined || this.#running) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#moving = false;
      void this.#run();
    }, CLIP_PICTURE_TIMING.settleMs);
  }

  /** The plan of the project as it is, whose layers stay the same objects while they say the same. */
  #planOf(state: ProjectState): RenderPlan | undefined {
    if (this.#plan?.state !== state) {
      const timeline = this.#options.timeline();
      const plan =
        timeline === undefined
          ? undefined
          : buildRenderPlan(allTurnedOn(state, timeline), timeline);
      this.#plan = { state, plan };
      this.#layers = new Map(plan?.layers.map((layer) => [layer.id, layer]));
    }
    return this.#plan.plan;
  }

  /** The clip to render as the project is, on the timeline or by itself. Nothing when it is gone. */
  #subjectOf(state: ProjectState, id: string): Subject | undefined {
    if (!id.startsWith(CARD)) {
      const plan = this.#planOf(state);
      const layer = this.#layers.get(id);
      return plan && layer && { state, plan, layer };
    }
    const known = this.#cards.get(id);
    if (known?.of === state) return known;
    this.#cards.delete(id);
    const alone = auditionPlan(state, { kind: "scene", id: id.slice(CARD.length) });
    const plan = alone && buildRenderPlan(alone.state, alone.timeline);
    const [layer] = plan?.layers ?? [];
    if (!alone || !plan || !layer) return undefined;
    const subject = { of: state, state: alone.state, plan, layer };
    this.#cards.set(id, subject);
    return subject;
  }

  /** What the pictures of a scene clip depend on. Where it is and what is done to it is no part. */
  #keyOf(layer: RenderLayer, plan: RenderPlan): string {
    const about = JSON.stringify([RECIPE, plan.width, plan.height, plan.background, plan.scenes]);
    const known = this.#keys.get(layer);
    if (known?.about === about) return known.key;
    const { revision = "", seed = 0 } = layer.source as { revision?: string; seed?: number };
    const box = boxOf(layer, layer.start, undefined, plan.stage);
    const length = Math.round((layer.end - layer.start) * 1e6);
    const key = hashOfText(
      JSON.stringify([
        about,
        revision,
        seed,
        layer.offset,
        length,
        box,
        layer.content ?? null,
        ...(layer.time ? [layer.time] : []),
      ]),
    );
    this.#keys.set(layer, { about, key });
    return key;
  }

  async #run(): Promise<void> {
    const store = this.#store;
    if (!store || this.#running || this.#options.isBusy()) return;
    const running: Running = { store, came: new Set() };
    this.#running = running;
    try {
      while (this.#waiting.size > 0 && store === this.#store && !this.#options.isBusy()) {
        const state = store.getState();
        // Changed while the last ones were rendered: once people stop.
        if (!this.#isStill(state)) break;
        const batch = await this.#nextBatch(store, state);
        if (batch.size === 0 || store !== this.#store) continue;
        // Reading what was kept took a moment, and people may have gone on.
        if (this.#options.isBusy()) {
          for (const { ids } of batch.values()) for (const id of ids) this.#waiting.set(id, true);
          break;
        }
        await this.#render(running, state, batch);
      }
    } finally {
      // What waits is of another project by now where this one was left.
      if (this.#running === running) {
        this.#running = undefined;
        if (this.#waiting.size > 0 && !this.#options.isBusy()) this.#soon();
      }
    }
  }

  /** Nobody changes anything or moves around in the timeline. */
  #isStill(state: ProjectState): boolean {
    return !this.#moving && !this.#hasChanged(state);
  }

  /** Whether clips were asked for since then in a later state of the project. */
  #hasChanged(state: ProjectState): boolean {
    return this.#state !== undefined && this.#state !== state;
  }

  /** The next clips to render, by what they show, without those there is a picture of already. */
  async #nextBatch(store: ProjectStore, state: ProjectState): Promise<Batch> {
    const batch: Batch = new Map();
    let found = false;
    this.#followPreview();
    // What was asked for last first, and the timeline before the cards of scenes.
    const asked = [...this.#waiting.keys()].toReversed();
    const [clips, cards] = [false, true].map((card) =>
      asked.filter((id) => id.startsWith(CARD) === card),
    ) as [string[], string[]];
    for (const id of [...clips, ...cards]) {
      // Reading takes a moment. Those that wait were asked for already as the project is by now:
      // looked at as it was, they would keep a picture of before, and nobody asks for them again.
      if (batch.size >= BATCH || this.#hasChanged(state)) break;
      this.#waiting.delete(id);
      this.#checked.add(id);
      const subject = this.#subjectOf(state, id);
      // Nothing to show now, as when its scene is gone: what it showed last stays, also from before.
      const key = subject && this.#keyOf(subject.layer, subject.plan);
      const isMade = key !== undefined && !this.#lacking.get(key)?.came && this.#made.get(key);
      if (isMade && this.#shown.get(id) === key) continue;
      if (isMade) {
        this.#shown.set(id, key);
        found = true;
        continue;
      }
      const same = key === undefined ? undefined : batch.get(key);
      if (same) {
        same.ids.push(id);
        continue;
      }
      const kept =
        this.#shown.has(id) && key === undefined ? undefined : await this.#read(store, id);
      if (store !== this.#store) {
        kept?.strip.image.close();
        return new Map();
      }
      if (kept && (key === undefined || kept.key === key || !this.#shown.has(id))) {
        const isAnother = this.#made.set(kept.key, kept.strip);
        this.#lacking.delete(kept.key);
        this.#shown.set(id, kept.key);
        found = true;
        // What shows the one before may not draw it again, and the next clip takes a moment.
        if (isAnother) this.#emitter.emit();
        if (key === undefined || kept.key === key) continue;
      } else kept?.strip.image.close();
      if (subject && this.#isLeftOut(subject.layer)) {
        this.#leftOut.add(id);
        continue;
      }
      if (subject && key !== undefined && !this.#hung && !this.#failed.has(sceneOf(subject.layer)))
        batch.set(key, { subject, ids: [id] });
    }
    if (found) this.#emitter.emit();
    return batch;
  }

  /**
   * Each in a compositor of its own. They share an origin, so next to one that hangs, or only takes
   * long to start, the others would look as if they did.
   */
  async #render(running: Running, state: ProjectState, batch: Batch): Promise<void> {
    const { store } = running;
    const left = new Map(batch);
    for (const [key, { subject, ids }] of batch) {
      running.came.clear();
      const files = await this.#filesOf(store, subject);
      if (store !== this.#store) return;
      // Asked after that, as people may have gone on meanwhile.
      if (this.#hung || !this.#isStill(state) || this.#options.isBusy()) break;
      if (this.#failed.has(sceneOf(subject.layer)) || this.#isLeftOut(subject.layer)) continue;
      const ended = await this.#renderOne(running, subject, files, key, ids);
      if (store !== this.#store) return;
      if (ended) left.delete(key);
    }
    for (const { ids } of left.values()) for (const id of ids) this.#again(id);
  }

  /** The files a scene is drawn from in that state of the project, as they are now. */
  async #filesOf(store: ProjectStore, { state, layer }: Subject): Promise<SceneFiles> {
    const { source } = layer;
    // A clip can show something else by now.
    if (source.kind !== "scene") return { all: [], here: new Map(), missing: [] };
    const all = [...new Set(filesOfScene(source))];
    const assets = new Set(source.assets.map(({ file }) => file));
    const here = new Map<string, Blob>();
    const media = this.#options.media(store, state);
    const missing: string[] = [];
    await Promise.all(
      all.map(async (hash) => {
        const file = await media.get(hash).catch(() => undefined);
        if (file && (await canRead(file))) here.set(hash, file);
        // A font that is not there comes from the editor, or there is no picture at all.
        else if (file || assets.has(hash)) missing.push(hash);
      }),
    );
    return { all, here, missing };
  }

  /**
   * Makes these again, as files changed while they were drawn. Asking for them is what does it, once
   * people leave the project alone, so a file that is written all the time is not followed any faster.
   */
  #redo(ids: readonly string[]): void {
    for (const id of ids) this.#checked.delete(id);
    this.#emitter.emit();
  }

  /** Whether it is over with this one, also when there is no picture of it. */
  async #renderOne(
    running: Running,
    { state, plan, layer }: Subject,
    files: SceneFiles,
    key: string,
    ids: readonly string[],
  ): Promise<boolean> {
    const { store } = running;
    const sheet = sheetOf(plan, layer);
    this.#options.starting?.(sceneOf(layer));
    const compositor = this.#options.compositor(
      state,
      sheet.plan,
      async (hash) =>
        files.all.includes(hash)
          ? files.here.get(hash)
          : this.#options.media(store, state).get(hash),
      () => (this.#hung = true),
    );
    if (!compositor) {
      this.#hung = true;
      return true;
    }
    running.compositor = compositor;
    running.scene = sceneOf(layer);
    running.stopped = false;
    const before = this.#losses;
    // Asked in one go with what follows from it: whatever comes after that finds it noted down.
    const hasCome = () => files.all.some((hash) => running.came.has(hash));
    try {
      const { image } = await compositor.look({
        cells: sheet.moments.map((at) => ({ seconds: at, marks: [] })),
        columns: sheet.moments.length,
        texts: false,
      });
      const strip = {
        count: sheet.moments.length,
        duration: layer.end - layer.start,
        from: layer.offset,
      };
      const decoded = await (this.#options.decode ?? createImageBitmap)(image);
      const isSame = await canReadAll([...files.here.values()]);
      if (store !== this.#store) {
        decoded.close();
        return true;
      }
      this.#lost.delete(sceneOf(layer));
      if (!isSame || hasCome()) {
        decoded.close();
        this.#redo(ids);
        return true;
      }
      // It may take the place of one that was drawn without a file that is there now.
      this.#made.set(key, { ...strip, image: decoded, gap: SHEET_GAP });
      const { missing } = files;
      if (missing.length > 0) this.#lacking.set(key, { files: missing, came: false });
      else this.#lacking.delete(key);
      for (const id of ids) this.#shown.set(id, key);
      this.#emitter.emit();
      if (missing.length > 0) return true;
      for (const id of ids) {
        if (store !== this.#store) break;
        await this.#write(store, id, key, strip, image);
      }
      return true;
    } catch (error) {
      if (store !== this.#store) return true;
      if (running.stopped) return false;
      const { reason } = failureOf(error);
      if (reason !== "graphics-lost" && reason !== "compositor") {
        const isSame = await canReadAll([...files.here.values()]);
        if (store !== this.#store) return true;
        // It may have failed for want of what is there now.
        if (!isSame || hasCome()) {
          this.#redo(ids);
          return true;
        }
      }
      console.warn("No picture of this scene", error);
      if (reason === "graphics-lost") {
        // Nothing is wrong with the scene. It is asked for again when it shows the next time, and
        // not right away: the compositor tried a few times by itself.
        // One that takes the card down each time ends, though. That it went meanwhile is what
        // counts: while the browser holds WebGL back after a loss, trying fails the same way.
        const scene = sceneOf(layer);
        const times = (this.#lost.get(scene) ?? 0) + (this.#losses > before ? 1 : 0);
        this.#lost.set(scene, times);
        if (times >= MOST_TRIES) this.#gaveUp(layer);
        else for (const id of ids) this.#checked.delete(id);
        return true;
      }
      this.#gaveUp(layer);
      // All of the compositor went with it, which is no better.
      if (reason === "compositor") this.#hung = true;
      return true;
    } finally {
      compositor.dispose();
      delete running.compositor;
      delete running.scene;
    }
  }

  #gaveUp(layer: RenderLayer): void {
    this.#failed.set(sceneOf(layer), filesOfScene(layer.source as SceneSource));
  }

  /** Kept by clip, so that each has one: what it is about goes first, on a line of its own. */
  async #write(
    store: ProjectStore,
    clip: string,
    key: string,
    strip: Omit<ClipStrip, "image" | "gap">,
    image: Blob,
  ): Promise<void> {
    try {
      const head = `${JSON.stringify({ key, ...strip })}\n`;
      await this.#options.media(store).put(storedAs(clip), new Blob([head, image]));
    } catch {
      // Without room it is made again next time.
    }
  }

  async #read(
    store: ProjectStore,
    clip: string,
  ): Promise<{ readonly key: string; readonly strip: ClipStrip } | undefined> {
    try {
      const file = await this.#options.media(store).get(storedAs(clip));
      if (!file) return undefined;
      const start = await file.slice(0, 400).text();
      const end = start.indexOf("\n");
      if (end < 0) return undefined;
      const { key, count, duration, from } = JSON.parse(start.slice(0, end)) as {
        key: string;
        count: number;
        duration: number;
        from: number;
      };
      const image = await (this.#options.decode ?? createImageBitmap)(file.slice(end + 1));
      return { key, strip: { image, count, duration, from, gap: SHEET_GAP } };
    } catch {
      return undefined;
    }
  }
}

/** Being rendered now: which scene, by `sceneKey`, and whether it had to give way. */
interface Running {
  readonly store: ProjectStore;
  /** The files that came since the one being drawn was begun, see `ClipPictures.fileCame`. */
  readonly came: Set<string>;
  compositor?: ScenePictures;
  scene?: string;
  stopped?: boolean;
}

/** What a scene is drawn from, by hash, as it was right before. */
interface SceneFiles {
  readonly all: readonly string[];
  /** Those that could be read, by hash: the compositor gets these very ones. */
  readonly here: ReadonlyMap<string, Blob>;
  /** Those that a picture goes without. */
  readonly missing: readonly string[];
}

/** A clip to render, and the project and the plan it is in. */
interface Subject {
  readonly state: ProjectState;
  readonly plan: RenderPlan;
  readonly layer: RenderLayer;
}

/** What to render, by what it shows: a clip of it, and all that show the same. */
type Batch = Map<string, { readonly subject: Subject; readonly ids: string[] }>;
