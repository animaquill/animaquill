import {
  boxOf,
  buildRenderPlan,
  hashOfText,
  type ClipState,
  type ProjectState,
  type ProjectStore,
  type RenderLayer,
  type RenderPlan,
} from "@animaquill/core";
import type { MediaStore } from "@animaquill/host";
import { SHEET_GAP, type LookResult, type LookSpec } from "@animaquill/render";
import { Emitter } from "../workbench/emitter.ts";

/**
 * The pictures that scenes and images show on the timeline. An image is its file, small. A scene has
 * a few moments of itself, rendered as the export renders it, in a compositor nobody sees: only for
 * the clips that show, once people leave the project alone for a moment, and never while they play,
 * drag or export. What was made is kept with the project in this browser, and until a change has a
 * new picture the old one stays.
 */

/** Pictures side by side, evenly spread over `duration` seconds of the clock of a clip. */
export interface ClipStrip {
  readonly image: ImageBitmap;
  readonly count: number;
  readonly duration: number;
  /** What the clock of the clip reads where the first picture begins. Without it, 0. */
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

/** Clips rendered in one compositor, which then goes. */
const BATCH = 6;
/** Clips that wait at most: the ones that showed last. */
const WAITING = 400;
/** Strips kept in memory by what they show, and images by file: the ones used last. */
const KEPT = 400;

/** Changes when pictures are made another way: what was kept is made again then. */
const RECIPE = 1;

const storedAs = (clip: string) => `scene-strip-1:${clip}`;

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
  /** What this browser keeps of the open project, and the files of its assets. */
  readonly media: (store: ProjectStore) => Pick<MediaStore, "get" | "put">;
  /** A compositor of its own that nobody sees, for the project as it is in `state`. */
  readonly compositor: (state: ProjectState, plan: RenderPlan) => ScenePictures;
  /** People need the computer, or scenes may not run or draw now: nothing is rendered meanwhile. */
  readonly isBusy: () => boolean;
  /** The preview had to stop the scene of a clip: here it would do the same. */
  readonly isBroken?: (clip: string) => boolean;
  /** A small picture of an image file, or undefined when it cannot be read. */
  readonly shrink?: (file: Blob, height: number) => Promise<ImageBitmap | undefined>;
  /** For tests. */
  readonly decode?: (file: Blob) => Promise<ImageBitmap>;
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
  };
}

/** The clips of a batch one after another, small, and the moments of each. */
export function sheetOf(
  plan: RenderPlan,
  layers: readonly RenderLayer[],
): { readonly plan: RenderPlan; readonly moments: readonly (readonly number[])[] } {
  const width = Math.max(1, Math.round((plan.width / plan.height) * PICTURE_HEIGHT));
  let at = 0;
  const placed: RenderLayer[] = [];
  const moments: number[][] = [];
  for (const layer of layers) {
    const length = layer.end - layer.start;
    const count = pictureCount(length);
    placed.push(plain(layer, plan, at));
    const start = at;
    moments.push(
      Array.from({ length: count }, (_, index) => start + ((index + 0.5) / count) * length),
    );
    at += length;
  }
  return {
    plan: { ...plan, width, height: PICTURE_HEIGHT, camera: {}, layers: placed, joins: [] },
    moments,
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
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(height * ratio)), height);
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.transferToImageBitmap();
    } catch {
      return undefined;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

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

  set(key: string, strip: ClipStrip): void {
    this.#strips.set(key, strip);
    if (this.#strips.size <= KEPT) return;
    const [oldest] = this.#strips.keys();
    if (oldest === undefined) return;
    this.#strips.get(oldest)?.image.close();
    this.#strips.delete(oldest);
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
  /** What could not be rendered. It is tried again once it is something else. */
  readonly #failed = new Set<string>();
  /** Scene clips that showed and were not looked at since the project changed last. */
  readonly #waiting = new Map<string, true>();
  readonly #checked = new Set<string>();
  #state: ProjectState | undefined;
  #plan: { readonly state: ProjectState; readonly plan: RenderPlan | undefined } | undefined;
  #layers = new Map<string, RenderLayer>();
  readonly #keys = new WeakMap<RenderLayer, { readonly about: string; readonly key: string }>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Clips came into view since the last picture: what is running stops after what it has. */
  #moving = false;
  #running: Running | undefined;
  /** Clips left out because their scene is broken in the preview. */
  readonly #broken = new Set<string>();

  constructor(options: ClipPicturesOptions) {
    this.#options = options;
    this.#store = options.session.store;
    options.session.subscribe(() => this.#followSession());
  }

  /** Hears when there is something new to show. */
  subscribe = this.#emitter.subscribe;

  /** What a clip shows, as far as it is there. Asking for it is what makes it. */
  stripOf(clip: ClipState): ClipStrip | undefined {
    const { kind } = clip.source;
    if (kind === "image") return this.#imageOf(clip);
    return kind === "scene" ? this.#sceneOf(clip) : undefined;
  }

  /** People went on with something else: what is being rendered stops, and goes on later. */
  giveWay(): void {
    const { isBroken, isBusy } = this.#options;
    const running = this.#running;
    if (running?.compositor && (isBusy() || running.clips?.some((id) => isBroken?.(id)))) {
      running.stopped = true;
      running.compositor.dispose();
    }
    for (const id of this.#broken) {
      if (isBroken?.(id)) continue;
      this.#broken.delete(id);
      this.#checked.delete(id);
      this.#waiting.set(id, true);
    }
    if (isBusy()) return;
    if (this.#waiting.size > 0) this.#soon();
  }

  /** The file of an asset is there now: an image that could not be shown is tried again. */
  fileCame(hash: string): void {
    if (this.#images.get(hash) !== undefined || !this.#images.delete(hash)) return;
    this.#emitter.emit();
  }

  #followSession(): void {
    const { store } = this.#options.session;
    if (store === this.#store) return;
    this.#store = store;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#running?.compositor?.dispose();
    for (const strip of this.#images.values()) strip?.image.close();
    this.#images.clear();
    this.#made.clear();
    this.#shown.clear();
    this.#failed.clear();
    this.#waiting.clear();
    this.#checked.clear();
    this.#broken.clear();
    this.#layers.clear();
    this.#state = undefined;
    this.#plan = undefined;
  }

  #imageOf(clip: ClipState): ClipStrip | undefined {
    const store = this.#store;
    const { media } = clip.source as { media?: { asset?: string } };
    const hash =
      media?.asset === undefined ? undefined : store?.getState().assets?.[media.asset]?.hash;
    if (!store || hash === undefined) return undefined;
    if (!this.#images.has(hash)) {
      this.#images.set(hash, undefined);
      this.#imageQueue = this.#imageQueue.then(() => this.#loadImage(store, hash));
    }
    return this.#images.get(hash);
  }

  async #loadImage(store: ProjectStore, hash: string): Promise<void> {
    if (store !== this.#store) return;
    try {
      const file = await this.#options.media(store).get(hash);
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

  #sceneOf(clip: ClipState): ClipStrip | undefined {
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
      const plan = timeline === undefined ? undefined : buildRenderPlan(state, timeline);
      this.#plan = { state, plan };
      this.#layers = new Map(plan?.layers.map((layer) => [layer.id, layer]));
    }
    return this.#plan.plan;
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
      JSON.stringify([about, revision, seed, layer.offset, length, box, layer.content ?? null]),
    );
    this.#keys.set(layer, { about, key });
    return key;
  }

  async #run(): Promise<void> {
    const store = this.#store;
    if (!store || this.#running || this.#options.isBusy()) return;
    const running: Running = { store };
    this.#running = running;
    try {
      while (this.#waiting.size > 0 && store === this.#store && !this.#options.isBusy()) {
        const state = store.getState();
        // Changed while the last ones were rendered: once people stop.
        if (this.#moving || (this.#state !== undefined && this.#state !== state)) break;
        const plan = this.#planOf(state);
        const batch = await this.#nextBatch(store, plan);
        if (batch.size === 0 || !plan || store !== this.#store) continue;
        // Reading what was kept took a moment, and people may have gone on.
        if (this.#options.isBusy()) {
          for (const { ids } of batch.values()) for (const id of ids) this.#waiting.set(id, true);
          break;
        }
        await this.#render(running, state, plan, batch);
      }
    } finally {
      this.#running = undefined;
      if (this.#waiting.size > 0 && store === this.#store && !this.#options.isBusy()) this.#soon();
    }
  }

  /** The next clips to render, by what they show, without those there is a picture of already. */
  async #nextBatch(store: ProjectStore, plan: RenderPlan | undefined): Promise<Batch> {
    const batch: Batch = new Map();
    let found = false;
    for (const id of [...this.#waiting.keys()].toReversed()) {
      if (batch.size >= BATCH) break;
      this.#waiting.delete(id);
      this.#checked.add(id);
      const layer = this.#layers.get(id);
      // Not in the picture now, as when it is hidden: what it showed last stays, also from before.
      const key = layer && plan ? this.#keyOf(layer, plan) : undefined;
      if (key !== undefined && this.#shown.get(id) === key && this.#made.get(key)) continue;
      if (key !== undefined && this.#made.get(key)) {
        this.#shown.set(id, key);
        found = true;
        continue;
      }
      if (this.#options.isBroken?.(id)) {
        this.#broken.add(id);
        continue;
      }
      const same = key === undefined ? undefined : batch.get(key);
      if (same) {
        same.ids.push(id);
        continue;
      }
      const kept =
        this.#shown.has(id) && key === undefined ? undefined : await this.#read(store, id);
      if (store !== this.#store) return new Map();
      if (kept && (key === undefined || kept.key === key || !this.#shown.has(id))) {
        this.#made.set(kept.key, kept.strip);
        this.#shown.set(id, kept.key);
        found = true;
        if (key === undefined || kept.key === key) continue;
      } else kept?.strip.image.close();
      if (layer && key !== undefined && !this.#failed.has(key))
        batch.set(key, { layer, ids: [id] });
    }
    if (found) this.#emitter.emit();
    return batch;
  }

  async #render(
    running: Running,
    state: ProjectState,
    plan: RenderPlan,
    batch: Batch,
  ): Promise<void> {
    const store = this.#store;
    if (!store) return;
    const entries = [...batch];
    const sheet = sheetOf(
      plan,
      entries.map(([, { layer }]) => layer),
    );
    const compositor = this.#options.compositor(state, sheet.plan);
    running.compositor = compositor;
    running.clips = entries.flatMap(([, { ids }]) => ids);
    running.stopped = false;
    let made = 0;
    try {
      for (const [index, [key, { layer, ids }]] of entries.entries()) {
        const seconds = sheet.moments[index] ?? [];
        try {
          const { image } = await compositor.look({
            cells: seconds.map((at) => ({ seconds: at, marks: [] })),
            columns: seconds.length,
            texts: false,
          });
          const strip = {
            count: seconds.length,
            duration: layer.end - layer.start,
            from: layer.offset,
          };
          const decoded = await (this.#options.decode ?? createImageBitmap)(image);
          if (store !== this.#store) {
            decoded.close();
            return;
          }
          this.#made.set(key, { ...strip, image: decoded, gap: SHEET_GAP });
          for (const id of ids) this.#shown.set(id, key);
          this.#emitter.emit();
          for (const id of ids) await this.#write(store, id, key, strip, image);
        } catch (error) {
          if (store !== this.#store) return;
          if (running.stopped) break;
          // The next ones may be fine, in a compositor of their own.
          console.warn("No picture of this scene", error);
          this.#failed.add(key);
          made = index + 1;
          break;
        }
        made = index + 1;
      }
    } finally {
      compositor.dispose();
      delete running.compositor;
      delete running.clips;
    }
    for (const [, { ids }] of entries.slice(made)) {
      for (const id of ids) {
        this.#checked.delete(id);
        this.#waiting.set(id, true);
      }
    }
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

/** Being rendered now: for which clips, and whether it had to give way. */
interface Running {
  readonly store: ProjectStore;
  compositor?: ScenePictures;
  clips?: readonly string[];
  stopped?: boolean;
}

/** What to render, by what it shows: a clip of it, and all that show the same. */
type Batch = Map<string, { readonly layer: RenderLayer; readonly ids: string[] }>;
