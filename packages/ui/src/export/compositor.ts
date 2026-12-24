import {
  filesOfLayer,
  type ProjectState,
  type RenderPlan,
  GLIMPSE_SIZE,
  type GlimpsedText,
} from "@animaquill/core";
import type { ProjectLibrary } from "@animaquill/host";
import {
  SCENE_CORNER,
  StillFailed,
  type EncodedChunk,
  type FrameToEncode,
  type FullPicture,
  type FromCompositor,
  type LookResult,
  type LookSpec,
  type SceneSetup,
  type SceneStatus,
  type ToCompositor,
  type GlimpseAnswer,
} from "@animaquill/render";
import type { SceneProblem } from "@animaquill/scene";
import { sceneContent } from "../preview/content.ts";
import { ForeignMessages } from "../preview/foreign.ts";
import { KeyboardKeeper } from "../preview/keyboard.ts";
import type { CompositorProcess } from "../preview/process.ts";
import type { PreviewStatus } from "../preview/status.ts";
import { CompositorWatch } from "../preview/watch.ts";
import { fontFileOf, usesFont } from "../preview/scene-fonts.ts";

export interface ExportCompositorOptions {
  readonly url: string;
  /** What it runs in. It stays out of the way, but it has to be somewhere that is on the screen. */
  readonly document: Document;
  readonly setup: SceneSetup;
  /** What is saved. What somebody is only trying out does not leave the preview. */
  readonly plan: RenderPlan;
  /** The picture as it would be exported, when the plan is a smaller one or a part of it. */
  readonly full?: FullPicture;
  /** What the plan was made from. It does not follow the project: an export is of one moment. */
  readonly state: ProjectState;
  /** Resolves to undefined when the file is not there. */
  readonly media: (hash: string) => Promise<Blob | undefined>;
  /** Scenes must stay away from there, also in the preview. */
  readonly onRetired?: (origin: string) => void;
  /** What it shares with all other compositors of the page. */
  readonly process?: CompositorProcess;
  /**
   * Nobody may see it at all, as for the cover of a project: it is as transparent as can be, but
   * stays on the screen in its corner, where scenes in it get drawn. `data-compositor` says what it
   * is for.
   */
  readonly unseen?: string;
  /** What scenes in it say while they run, for who looks at what they show. */
  readonly heard?: SceneEars;
}

/** What scenes in a compositor say: what their code did wrong, and how they are doing. */
export interface SceneEars {
  problem(layer: string, revision: string, problem: SceneProblem): void;
  status(layer: string, status: SceneStatus): void;
}

interface Pending {
  readonly done: (answer: ImageBitmap | GlimpseAnswer | undefined) => void;
  readonly failed: (reason: unknown) => void;
}

/** What gets asked and answered by request. */
type Request =
  | { readonly type: "still"; readonly seconds: number }
  | { readonly type: "glimpse"; readonly seconds: number }
  | { readonly type: "encode-start"; readonly config: VideoEncoderConfig }
  | ({ readonly type: "encode-frame" } & FrameToEncode)
  | { readonly type: "encode-end" }
  | { readonly type: "encode-flush" };

const stoppedAnswering = () => new StillFailed({ reason: "compositor" });

/** The window the compositor was in has been closed, and it went with it. */
export class WindowClosed extends Error {
  constructor() {
    super("The window of the export was closed");
  }
}

/** Larger than any frame an encoder gives at any bitrate it takes. */
export const MAX_CHUNK_BYTES = 64 * 1024 * 1024;
/** What a decoder needs to know first is a few hundred bytes. */
export const MAX_DESCRIPTION_BYTES = 64 * 1024;

/**
 * Bytes as they came in a message, from this page or a window of its own, where `instanceof` says
 * no. Anything else, a number or something with a length, is not bytes, however it would convert.
 */
function bytesOf(value: unknown, most: number): Uint8Array | undefined {
  const tag = Object.prototype.toString.call(value);
  if (tag === "[object ArrayBuffer]") {
    const buffer = value as ArrayBuffer;
    return buffer.byteLength <= most ? new Uint8Array(buffer) : undefined;
  }
  if (!ArrayBuffer.isView(value) || value.byteLength > most) return undefined;
  if (Object.prototype.toString.call(value.buffer) !== "[object ArrayBuffer]") return undefined;
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

/**
 * A chunk as if it had been made on this page, which libraries check with `instanceof`. What does
 * not even have the shape of one says what is wrong instead: it gets checked before anything of it
 * is copied, since what the sandbox sends could be anything.
 */
export function ownChunk(raw: unknown): EncodedChunk | string {
  if (typeof raw !== "object" || raw === null) return "chunk";
  const { data, key, timestamp, duration, decoderConfig } = raw as Record<string, unknown>;
  const bytes = bytesOf(data, MAX_CHUNK_BYTES);
  if (!bytes) return "data";
  let config: VideoDecoderConfig | undefined;
  if (decoderConfig !== undefined) {
    if (typeof decoderConfig !== "object" || decoderConfig === null) return "config";
    const { codec, description, codedWidth, codedHeight } = decoderConfig as Record<
      string,
      unknown
    >;
    if (typeof codec !== "string" || codec.length > 100) return "codec";
    const size = (value: unknown) =>
      value === undefined || (Number.isInteger(value) && (value as number) > 0);
    if (!size(codedWidth) || !size(codedHeight)) return "config";
    const head =
      description === undefined ? undefined : bytesOf(description, MAX_DESCRIPTION_BYTES);
    if (description !== undefined && !head) return "description";
    config = {
      ...(decoderConfig as VideoDecoderConfig),
      ...(head && { description: new Uint8Array(head) }),
    };
  }
  return {
    data: new Uint8Array(bytes).buffer,
    key: key as boolean,
    timestamp: timestamp as number,
    duration: duration as number,
    ...(config && { decoderConfig: config }),
  };
}

/** So many texts of a glimpse are taken. */
const MOST_TEXTS = 200;

/** A glimpse as it came in a message, checked like a chunk is, or nothing for what is not one. */
export function ownGlimpse(raw: unknown): GlimpseAnswer | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { gray, texts } = raw as Record<string, unknown>;
  const cells = bytesOf(gray, GLIMPSE_SIZE.width * GLIMPSE_SIZE.height);
  if (!cells) return undefined;
  const taken = (Array.isArray(texts) ? texts.slice(0, MOST_TEXTS) : []).flatMap(
    (each: unknown): GlimpsedText[] => {
      if (typeof each !== "object" || each === null) return [];
      const { layer, text, x, y, width, height } = each as Record<string, unknown>;
      const isNumber = (value: unknown): value is number => Number.isFinite(value);
      if (typeof layer !== "string" || typeof text !== "string") return [];
      if (!isNumber(x) || !isNumber(y) || !isNumber(width) || !isNumber(height)) return [];
      return [{ layer, text: text.slice(0, 100), x, y, width, height }];
    },
  );
  return { gray: new Uint8Array(cells), ...(taken.length > 0 && { texts: taken }) };
}

/**
 * A compositor of its own for an export, next to the one of the preview. That one shows whatever is
 * there by now and what people are trying out, and it goes wherever the playhead goes.
 *
 * Unlike the one for strips this one cannot be hidden: scenes only get drawn in a frame that has
 * pixels on the screen. So the corner of it where they sit stays on the screen.
 */
export class ExportCompositor {
  readonly #options: ExportCompositorOptions;
  readonly #frame: HTMLIFrameElement;
  /** Where its messages arrive: a document in a window of its own is not this page. */
  readonly #window: Window;
  readonly #foreign: ForeignMessages;
  readonly #keyboard: KeyboardKeeper;
  readonly #watch: CompositorWatch;
  readonly #ready = Promise.withResolvers<void>();
  readonly #pending = new Map<number, Pending>();
  /** Pictures for AI on their way, by request. */
  readonly #looks = new Map<
    number,
    { readonly done: (result: LookResult) => void; readonly failed: (reason: unknown) => void }
  >();
  #saidHello = false;
  #nextRequest = 0;
  /** Why it is gone, if it is. */
  #stopped: unknown;
  #onChunk: ((chunk: EncodedChunk) => void) | undefined;
  /** What came back is not even a chunk. */
  #onWrong: ((what: string) => void) | undefined;
  /** What the compositor said hello with, if anything. */
  #port: MessagePort | undefined;
  #stopProcess: (() => void) | undefined;

  constructor(options: ExportCompositorOptions) {
    this.#options = options;
    const { document: mount, url } = options;
    const view = mount.defaultView;
    if (!view) throw new Error("A compositor needs a document in a window");
    this.#window = view;
    // oxlint-disable-next-line react/iframe-missing-sandbox -- the next line, and this is no React
    const frame = mount.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.tabIndex = -1;
    frame.title = "";
    Object.assign(frame.style, {
      position: "fixed",
      right: "0",
      bottom: "0",
      width: `${SCENE_CORNER}px`,
      height: `${SCENE_CORNER}px`,
      border: "0",
      pointerEvents: "none",
      // Under something opaque a scene crawls, see the research on scenes.
      zIndex: "2147483647",
      // Transparent is still on the screen: what is hidden, or outside it, does not get drawn.
      ...(options.unseen !== undefined && { opacity: "0" }),
    });
    if (options.unseen !== undefined) {
      frame.dataset["compositor"] = options.unseen;
      frame.name = options.unseen;
      frame.setAttribute("aria-hidden", "true");
    }
    this.#frame = frame;
    this.#foreign = new ForeignMessages(
      () => frame.contentWindow,
      (index, frames) => this.#send({ type: "evict", index, frames }),
    );
    this.#keyboard = new KeyboardKeeper(
      frame,
      (request) => this.#send({ type: "focus-taken", request }),
      mount,
    );
    const { process } = options;
    this.#watch = new CompositorWatch(
      (nonce) => this.#send({ type: "ping", nonce }),
      (phase) => {
        this.#stop(stoppedAnswering());
        if (phase !== "hello") process?.hangs();
      },
      undefined,
      () => mount,
    );
    this.#stopProcess = process?.onHang(() => this.#watch.othersHang());
    // A window of its own goes away with everything in it when people close it.
    view.addEventListener("pagehide", this.#onGone);
    // Nobody is waiting yet when it stops answering while it starts.
    this.#ready.promise.catch(() => {});
    const begin = () => {
      if (this.#stopped !== undefined) return;
      // It says hello once it has loaded, so this has to listen first.
      view.addEventListener("message", this.#onMessage);
      frame.src = url;
      mount.body.append(frame);
    };
    const rest = process?.restMs ?? 0;
    if (rest > 0) setTimeout(begin, rest);
    else begin();
  }

  /**
   * A picture of a moment with everything in it, at the size of the output. Rejects with
   * `StillFailed` when that cannot be had. The picture belongs to whoever gets it.
   */
  async still(seconds: number): Promise<ImageBitmap> {
    return (await this.#ask({ type: "still", seconds })) as ImageBitmap;
  }

  /**
   * A picture for AI, see `LookSpec`: made, drawn on and encoded in the compositor. Rejects with
   * `StillFailed` when a moment of it has no picture, with which moment as `cell`.
   */
  async look(spec: LookSpec): Promise<LookResult> {
    await this.#ready.promise;
    if (this.#stopped !== undefined) throw this.#stopped;
    this.#nextRequest += 1;
    const request = this.#nextRequest;
    return new Promise((done, failed) => {
      this.#looks.set(request, { done, failed });
      this.#send({ type: "look", request, ...spec });
    });
  }

  /**
   * Starts the encoder of an export. What comes out of it goes to `onChunk`, in the order to decode
   * it in, and all of it before `finishEncoding` is over.
   */
  async startEncoding(
    config: VideoEncoderConfig,
    onChunk: (chunk: EncodedChunk) => void,
    onWrong: (what: string) => void = () => {},
  ): Promise<void> {
    this.#onChunk = onChunk;
    this.#onWrong = onWrong;
    await this.#ask({ type: "encode-start", config });
  }

  /** What a moment looks like, small, see `Glimpse` of the core. Rejects like `still`. */
  async glimpse(seconds: number): Promise<GlimpseAnswer | undefined> {
    return (await this.#ask({ type: "glimpse", seconds })) as GlimpseAnswer | undefined;
  }

  /**
   * Over once the frame is in the encoder, with what it looks like where that was asked for.
   * Rejects like `still` when there is no picture.
   */
  async encodeFrame(frame: FrameToEncode): Promise<GlimpseAnswer | undefined | void> {
    return (await this.#ask({ type: "encode-frame", ...frame })) as GlimpseAnswer | undefined;
  }

  async finishEncoding(): Promise<void> {
    await this.#ask({ type: "encode-end" });
  }

  /** Over once all frames so far came out of the encoder, which goes on after that. */
  async flushEncoding(): Promise<void> {
    await this.#ask({ type: "encode-flush" });
  }

  async #ask(question: Request): Promise<ImageBitmap | GlimpseAnswer | undefined> {
    await this.#ready.promise;
    if (this.#stopped !== undefined) throw this.#stopped;
    this.#nextRequest += 1;
    const request = this.#nextRequest;
    return new Promise((done, failed) => {
      this.#pending.set(request, { done, failed });
      this.#send({ ...question, request } as ToCompositor);
    });
  }

  /** Whatever it was doing ends with it, and so do the scenes in it. */
  dispose(): void {
    this.#stop(new DOMException("Export stopped", "AbortError"));
  }

  #onGone = (): void => {
    this.#stop(new WindowClosed());
  };

  #stop(reason: unknown): void {
    this.#stopped ??= reason;
    this.#window.removeEventListener("pagehide", this.#onGone);
    this.#onChunk = undefined;
    this.#onWrong = undefined;
    this.#stopProcess?.();
    this.#watch.dispose();
    this.#keyboard.dispose();
    this.#window.removeEventListener("message", this.#onMessage);
    this.#frame.remove();
    this.#port?.close();
    this.#ready.reject(reason);
    for (const { failed } of this.#pending.values()) failed(reason);
    this.#pending.clear();
    for (const { failed } of this.#looks.values()) failed(reason);
    this.#looks.clear();
  }

  #send(message: ToCompositor): void {
    if (this.#port) {
      // A port goes to whoever has the other end, and has no origin to name.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- see above
      this.#port.postMessage(message);
      return;
    }
    // The sandbox has no origin of its own to name.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- see above
    this.#frame.contentWindow?.postMessage(message, "*");
  }

  /** Reading `data` is what builds a message, so that only happens for what comes from the frame. */
  #onMessage = (event: MessageEvent<FromCompositor>): void => {
    const { source } = event;
    if (source !== this.#frame.contentWindow) {
      this.#foreign.note(source);
      return;
    }
    const { data } = event;
    if (data.type === "ready") {
      // Written from this page, a message to a frame in a window of its own does not come from
      // that window, and the compositor would not take it. A port does not say where it is from.
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- not every message has them
      this.#port = event.ports?.[0];
      this.#hello();
    } else if (data.type === "pong") this.#watch.pong(data.nonce);
    else if (data.type === "focus-checked") this.#keyboard.checked(data.request);
    else if (data.type === "needs") void this.#sendFile(data.id);
    else if (data.type === "needs-scene") void this.#sendScene(data.scene, data.revision);
    else if (data.type === "origin-retired") this.#options.onRetired?.(data.origin);
    else if (data.type === "scene-problem")
      this.#options.heard?.problem(data.layer, data.revision, data.problem);
    else if (data.type === "scene-status") this.#options.heard?.status(data.layer, data.status);
    else if (data.type === "still") this.#answer(data);
    else if (data.type === "look") this.#answerLook(data);
    else if (data.type === "encode-answer") this.#answerEncoding(data);
    else if (data.type === "encoded") {
      const chunk = ownChunk(data);
      if (typeof chunk === "string") this.#onWrong?.(chunk);
      else this.#onChunk?.(chunk);
    }
  };

  #answerEncoding({
    request,
    failure,
    glimpse,
  }: Extract<FromCompositor, { type: "encode-answer" }>) {
    const pending = this.#pending.get(request);
    this.#pending.delete(request);
    if (failure) pending?.failed(new StillFailed(failure));
    else pending?.done(ownGlimpse(glimpse));
  }

  /** A page that loads for a second time knows nothing, and an export cannot start over by itself. */
  #hello(): void {
    if (this.#saidHello) {
      this.#stop(stoppedAnswering());
      return;
    }
    this.#saidHello = true;
    this.#watch.ready();
    const { setup, plan, full } = this.#options;
    this.#send({ type: "exporting" });
    this.#send({ type: "setup", ...setup });
    this.#send({ type: "plan", plan, ...(full && { full }) });
    this.#ready.resolve();
  }

  #answer(answer: Extract<FromCompositor, { type: "still" }>): void {
    const pending = this.#pending.get(answer.request);
    this.#pending.delete(answer.request);
    if ("image" in answer) {
      if (pending) pending.done(answer.image);
      else answer.image.close();
    } else pending?.failed(new StillFailed(answer.failure));
  }

  /** What came back is checked: only pictures as blobs, and words and numbers, are taken. */
  #answerLook(answer: Extract<FromCompositor, { type: "look" }>): void {
    const pending = this.#looks.get(answer.request);
    this.#looks.delete(answer.request);
    if (!pending) return;
    if ("failure" in answer) {
      pending.failed(Object.assign(new StillFailed(answer.failure), { cell: answer.cell }));
      return;
    }
    const isBlob = (value: unknown): value is Blob => value instanceof Blob;
    const { image, clean, lossless, diff, width, height, cells } = answer;
    if (!isBlob(image) || !Number.isInteger(width) || !Number.isInteger(height)) {
      pending.failed(new StillFailed({ reason: "failed", message: "Not a picture" }));
      return;
    }
    pending.done({
      image,
      width,
      height,
      ...(isBlob(clean) && { clean }),
      ...(isBlob(lossless) && { lossless }),
      ...(diff && isBlob(diff.image) && Number.isFinite(diff.ratio) && { diff }),
      cells: Array.isArray(cells) ? cells : [],
    });
  }

  /** The sandbox runs code from projects, so it only gets what the plan uses. */
  async #sendFile(id: string): Promise<void> {
    const { plan, media } = this.#options;
    const used = plan.layers.some((layer) => filesOfLayer(layer).includes(id));
    const file = used
      ? await media(id).catch(() => undefined)
      : usesFont(plan, id)
        ? await fontFileOf(id, media)
        : undefined;
    this.#send(file ? { type: "file", id, file } : { type: "no-file", id });
  }

  async #sendScene(scene: string, revision: string): Promise<void> {
    const { state, plan, media } = this.#options;
    const content = await sceneContent(state, plan, { scene, revision }, media);
    if (!content) return;
    const { message } = content;
    const missing = [...content.missing, ...content.missingFonts];
    if (missing.length === 0) {
      this.#send(message);
      return;
    }
    // The scene would run without it, and what comes out would be a picture with a hole in it.
    const layer = plan.layers.find(
      ({ source }) => source.kind === "scene" && source.revision === revision,
    );
    const failure = { reason: "library", layer: layer?.id ?? "", libraries: missing } as const;
    this.#stop(new StillFailed(failure));
  }
}

/** Where an export compositor runs from and what it has to know about scenes. */
export interface ExportSite {
  readonly projects: ProjectLibrary;
  readonly preview: PreviewStatus;
  readonly compositorUrl: string;
  readonly sceneOrigins: readonly string[];
  readonly sceneStage: "plain" | undefined;
}

/** What a compositor of an export starts with, for a project in one state. */
export function exportCompositorOptions(
  { projects, preview, compositorUrl, sceneOrigins, sceneStage }: ExportSite,
  state: ProjectState,
  project: string,
  plan: RenderPlan,
): ExportCompositorOptions {
  const media = projects.media(project);
  const { runScenes, skip } = preview.getSnapshot();
  const setup: SceneSetup = {
    // The preview starts at the other end: scenes on one origin hang together.
    origins: sceneOrigins.toReversed(),
    retired: preview.retiredOrigins,
    compositor: new URL(compositorUrl, document.baseURI).origin,
    run: runScenes,
    // What took the page down would do so here as well, where nobody sees it.
    skip,
    startsOver: true,
    ...(sceneStage && { stage: sceneStage }),
  };
  return {
    // A window of its own has no address to go from.
    url: new URL(compositorUrl, document.baseURI).href,
    document,
    setup,
    plan,
    state,
    media: (hash) => media.get(hash),
    onRetired: (origin) => preview.noteRetired(origin),
    process: preview.process,
  };
}

/**
 * The same for pictures that nobody started: scenes that hung in this page do not run again for
 * them, and one that hangs now does not start over. An export runs them, and starts them over, since
 * people asked for it and what held a scene up may be over.
 */
export const withoutHung = (
  preview: PreviewStatus,
  options: ExportCompositorOptions,
): ExportCompositorOptions => ({
  ...options,
  setup: { ...options.setup, hung: preview.hungScenes, startsOver: false },
});
