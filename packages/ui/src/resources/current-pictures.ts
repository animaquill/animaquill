import {
  buildRenderPlan,
  type ProjectState,
  type RenderLayer,
  type RenderPlan,
} from "@animaquill/core";
import type { FullPicture } from "@animaquill/render";
import { Emitter } from "../workbench/emitter.ts";
import { PREVIEW_HEIGHT, PREVIEW_WIDTH, type PreviewSides } from "./transition-preview.ts";

/**
 * What the clip that people are at shows, and the two of a cut it is at, for the small pictures of the
 * transitions and effects tabs: how one would look on what they work on, and not on a sample. Drawn
 * once for a clip, by a compositor of its own as the pictures for AI are, and only while one of
 * those tabs is on the page and nothing plays. Until then, and without a clip, the samples show.
 */

/** Before it looks again what people are at, in milliseconds, so that clicking around costs nothing. */
const SETTLE_MS = 400;
/** Two clips on a track that are no further apart than this follow each other. */
const TOUCHING = 0.001;

export interface CurrentPicturesOptions {
  readonly subscribe: (changed: () => void) => () => void;
  /** What people are at now, or nothing while they do something that this must not slow down. */
  readonly now: () => WhereNow | undefined;
  readonly views: (
    state: ProjectState,
    plan: RenderPlan,
    seconds: readonly number[],
    full: FullPicture,
  ) => Promise<readonly (Blob | undefined)[]>;
}

/** The clip people are at, and the two sides of a cut it is one of, as far as there is one. */
export interface CurrentSides extends Partial<PreviewSides> {
  readonly clip?: OffscreenCanvas;
}

export interface WhereNow {
  readonly state: ProjectState;
  readonly timeline: string;
  readonly selection: ReadonlySet<string>;
  /** Where the playhead is, in seconds. */
  readonly seconds: number;
}

/** What to draw of which clips: a plan with only those, and the moment of each. */
export interface PicturesPlan {
  /** The same as long as the pictures would be. */
  readonly key: string;
  readonly plan: RenderPlan;
  /** The picture of the project that the plan is a small one of. */
  readonly full: FullPicture;
  /** The moment for each side, or nothing where there is no clip after the first. */
  readonly from: number;
  readonly to: number | undefined;
  /** Which of the two is the clip people are at: the last clip of a row is at the cut before it. */
  readonly clip: "from" | "to";
}

/** Only what a clip shows, over all of the picture: no transitions, effects or place of its own. */
function plain(layer: RenderLayer): RenderLayer {
  const { enter: _enter, exit: _exit, effects: _effects, shows: _shows, ...rest } = layer;
  const channels = Object.fromEntries(
    Object.entries(layer.channels).filter(
      ([path]) => !/^(transform\.|effect\.|opacity$|blend$)/.test(path),
    ),
  );
  return { ...rest, fit: layer.fit === "fixed" ? "fixed" : "cover", channels };
}

/** Which clips the small pictures are of: the one selected or at the playhead, and its neighbor. */
export function picturesPlan(where: WhereNow): PicturesPlan | undefined {
  const { state, timeline, selection, seconds } = where;
  const base = buildRenderPlan(state, timeline);
  if (!base || base.layers.length === 0) return undefined;
  const trackOf = (layer: RenderLayer) => state.timelines[timeline]?.clips[layer.id]?.track;
  const here = ({ start, end }: RenderLayer) => seconds >= start && seconds < end;
  const chosen = base.layers.filter(({ id }) => selection.has(id));
  const main =
    chosen.find(here) ?? chosen[0] ?? base.layers.findLast(here) ?? (base.layers[0] as RenderLayer);
  const track = trackOf(main);
  const beside = (a: RenderLayer, b: RenderLayer) =>
    Math.abs(a.end - b.start) <= TOUCHING && trackOf(a) === track && trackOf(b) === track;
  const next = base.layers.find((layer) => beside(main, layer));
  const before = next ? undefined : base.layers.find((layer) => beside(layer, main));
  const [from, to] = before ? [before, main] : [main, next];
  const momentOf = (layer: RenderLayer): number =>
    layer === main && here(layer) ? seconds : (layer.start + layer.end) / 2;
  const layers = [from, ...(to ? [to] : [])].map(plain);
  const clip = main === from ? "from" : "to";
  return {
    clip,
    // Not the moment: the playhead moving over a clip is no reason to draw it again.
    key: JSON.stringify([
      clip,
      base.width,
      base.height,
      layers.map(({ source, fit, offset, content }) => [source, fit, offset, content]),
    ]),
    plan: { ...base, width: PREVIEW_WIDTH, height: heightFor(base), layers, joins: [], camera: {} },
    full: { width: base.width, height: base.height, camera: {} },
    from: momentOf(from),
    to: to && momentOf(to),
  };
}

/** As high as a picture of the project is at the width of a small one, in even pixels. */
const heightFor = ({ width, height }: Pick<RenderPlan, "width" | "height">): number =>
  Math.max(Math.round((PREVIEW_WIDTH * height) / width / 2) * 2, 2);

/** A picture as the middle of a small one, which it fills. */
async function smallOf(blob: Blob): Promise<OffscreenCanvas> {
  const image = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const scale = Math.max(PREVIEW_WIDTH / image.width, PREVIEW_HEIGHT / image.height);
  const [width, height] = [image.width * scale, image.height * scale];
  const context = canvas.getContext("2d");
  context?.drawImage(
    image,
    (PREVIEW_WIDTH - width) / 2,
    (PREVIEW_HEIGHT - height) / 2,
    width,
    height,
  );
  image.close();
  return canvas;
}

const NONE: CurrentSides = {};

export class CurrentPictures {
  readonly #options: CurrentPicturesOptions;
  readonly #emitter = new Emitter();
  readonly #watching = new Set<Element>();
  #pictures: CurrentSides = NONE;
  #key: string | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #drawing = false;
  #stop: (() => void) | undefined;
  /** Behind another tab nothing is drawn, so coming back looks again. */
  #shown: IntersectionObserver | undefined;

  constructor(options: CurrentPicturesOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  /** The pictures as they are now, the same object until there are others. */
  getSnapshot = (): CurrentSides => this.#pictures;

  /** Keeps the pictures up to date as long as this element of a tab is on the page. */
  watch(element: Element): () => void {
    this.#watching.add(element);
    this.#stop ??= this.#options.subscribe(this.#look);
    if (typeof IntersectionObserver === "function") {
      this.#shown ??= new IntersectionObserver(this.#look);
      this.#shown.observe(element);
    }
    this.#look();
    return () => {
      this.#watching.delete(element);
      this.#shown?.unobserve(element);
      if (this.#watching.size > 0) return;
      this.#stop?.();
      this.#stop = undefined;
      clearTimeout(this.#timer);
      this.#timer = undefined;
    };
  }

  #look = (): void => {
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      void this.#draw();
    }, SETTLE_MS);
  };

  #show(pictures: CurrentSides): void {
    if (pictures === this.#pictures) return;
    this.#pictures = pictures;
    this.#emitter.emit();
  }

  async #draw(): Promise<void> {
    if (this.#drawing || ![...this.#watching].some((element) => element.isConnected)) return;
    const where = this.#options.now();
    if (!where) return;
    const wanted = picturesPlan(where);
    if (wanted?.key === this.#key) return;
    this.#key = wanted?.key;
    if (!wanted) {
      // The clip they were of is gone, or its project is closed: the samples again.
      this.#show(NONE);
      return;
    }
    this.#drawing = true;
    try {
      const { from, to, clip } = wanted;
      const moments = to === undefined ? [from] : [from, to];
      const views = await this.#options.views(where.state, wanted.plan, moments, wanted.full);
      const [first, second] = await Promise.all(views.map((view) => view && smallOf(view)));
      const main = clip === "from" ? first : second;
      this.#show({
        ...(main && { clip: main }),
        ...(first && { from: first }),
        ...(second && { to: second }),
      });
    } catch (error) {
      // The samples are good enough, and the pictures before were of something else.
      this.#show(NONE);
      console.warn("The small pictures of a clip could not be drawn", error);
    } finally {
      this.#drawing = false;
      // What people went to in the meantime.
      if (this.#stop) this.#look();
    }
  }
}
