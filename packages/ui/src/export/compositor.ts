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
  isHarm,
  type EncodedChunk,
  type FrameToEncode,
  type FullPicture,
  type FromCompositor,
  type LookResult,
  type LookSpec,
  type SceneSetup,
  type SceneStatus,
  type SceneVersion,
  type ToCompositor,
  type GlimpseAnswer,
} from "@animaquill/render";
import type { SceneProblem } from "@animaquill/scene";
import { pictureOrigin } from "../audition/origins.ts";
import { inMemory } from "../graphics/memory.ts";
import { pageGraphics } from "../graphics/page-graphics.ts";
import { sceneContent } from "../preview/content.ts";
import { KeyboardKeeper } from "../preview/keyboard.ts";
import { CompositorLine } from "../preview/line.ts";
import type { CompositorProcess } from "../preview/process.ts";
import type { PreviewStatus } from "../preview/status.ts";
import { sendAway, unseen as farewell } from "../preview/send-away.ts";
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
  /** A scene was taken away for what it did, see `isHarm`. Whoever ran it, that is its own doing. */
  readonly onHarm?: (scene: SceneVersion, status: SceneStatus) => void;
  /** What it shares with all other compositors of the page. */
  readonly process?: CompositorProcess;
  /**
   * Nobody may see it at all, as for the cover of a project: it is as transparent as it can be for
   * scenes in it to get drawn, in its corner of the screen. `data-compositor` says what it is for.
   */
  readonly unseen?: string;
  /** What scenes in it say while they run, for who looks at what they show. */
  readonly heard?: SceneEars;
}

/** What scenes in a compositor say: what their code did wrong, and how they are doing. */
export interface SceneEars {
  problem(layer: string, revision: string, problem: SceneProblem): void;
  /** `ran` is what ran for that, if anything did, see `scene-status`. */
  status(layer: string, status: SceneStatus, ran?: SceneVersion): void;
}

/** What gets asked and answered by request. */
type Request =
  | { readonly type: "still"; readonly seconds: number }
  | ({ readonly type: "look" } & LookSpec)
  | { readonly type: "glimpse"; readonly seconds: number }
  | { readonly type: "encode-start"; readonly config: VideoEncoderConfig }
  | ({ readonly type: "encode-frame" } & FrameToEncode)
  | { readonly type: "encode-end" }
  | { readonly type: "encode-flush" };

/** A question without its answer yet, with what it takes to ask it again. */
interface Pending {
  readonly question: Request;
  /** How often it was asked again, because the graphics card went away meanwhile. */
  again: number;
  readonly done: (answer: unknown) => void;
  readonly failed: (reason: unknown) => void;
}

/** So often a question gets asked again. One that takes the graphics card down each time ends. */
const MOST_AGAIN = 3;

/** One page of a compositor, from its first message to its last. */
interface OpenPage {
  readonly frame: HTMLIFrameElement;
  /**
   * Everything it is told goes ahead, see `CompositorLine`, which keeps it in order as well. Written
   * from this page, a message to a frame in a window of its own does not come from that window, and
   * the compositor would not take it. A port does not say where it is from.
   */
  readonly line: CompositorLine;
  readonly keyboard: KeyboardKeeper;
  readonly watch: CompositorWatch;
  saidHello: boolean;
}

const stoppedAnswering = () => new StillFailed({ reason: "compositor" });
const graphicsLost = () => new StillFailed({ reason: "graphics-lost" });

/**
 * For a while after the graphics card went away, a browser may give no WebGL to any page. A new
 * compositor cannot always tell that from a browser that has it turned off, and says so. This page
 * knows, or the browser said it itself, see `heldBack` of `StillFailure`: people should try again
 * then, and not go looking through their settings.
 */
export async function withoutBlame<Answer>(asked: Promise<Answer>): Promise<Answer> {
  try {
    return await asked;
  } catch (error) {
    if (!(error instanceof StillFailed) || error.failure.reason !== "graphics") throw error;
    if (!error.failure.heldBack && !pageGraphics.isUnsure) throw error;
    // With which moment of a look it was.
    throw Object.assign(graphicsLost(), { cell: (error as { cell?: number }).cell });
  }
}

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
 *
 * When the graphics card goes away, what the page of it holds is gone. Then another page takes its
 * place, and what has no answer yet is asked again, without anybody having to know. Only an encoder
 * cannot go on on another page: everything asked fails then, and the export starts one again from
 * the last place it kept.
 */
export class ExportCompositor {
  readonly #options: ExportCompositorOptions;
  /** Where its messages arrive: a document in a window of its own is not this page. */
  readonly #window: Window;
  /** Nothing between one the graphics card took along and the next question. */
  #page: OpenPage | undefined;
  /** By request, in the order they were asked. */
  readonly #pending = new Map<number, Pending>();
  /** Where scenes must stay away from since it started, for the next page of it. */
  readonly #retired: string[] = [];
  /** An encoder was started and has not ended. */
  #encodes = false;
  #nextRequest = 0;
  /** Why it is gone, if it is. */
  #stopped: unknown;
  #onChunk: ((chunk: EncodedChunk) => void) | undefined;
  /** What came back is not even a chunk. */
  #onWrong: ((what: string) => void) | undefined;
  readonly #stopProcess: (() => void) | undefined;
  /** Pages of it in the document, also those on their way out. */
  #pages = 0;
  readonly #out = Promise.withResolvers<void>();

  constructor(options: ExportCompositorOptions) {
    this.#options = options;
    const view = options.document.defaultView;
    // People closed it before this, which its event no longer tells.
    if (!view || view.closed) throw new WindowClosed();
    this.#window = view;
    this.#stopProcess = options.process?.onHang(() => this.#page?.watch.othersHang());
    // A window of its own goes away with everything in it when people close it.
    view.addEventListener("pagehide", this.#onGone);
    this.#open();
  }

  /**
   * Over once it ended and its last page is out of the document. Before that, a window it is in must
   * not close: with a page that still sends pictures the preview loses the graphics card, see
   * `Farewell`.
   */
  get gone(): Promise<void> {
    return this.#out.promise;
  }

  /** Puts a page of it there. Each one starts with the same, and knows nothing of the one before. */
  #open(): void {
    const { document: mount, url, unseen, process } = this.#options;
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
      // What is hidden, outside of the screen or fully transparent does not get drawn, and once a
      // few frames of a scene were not, the browser gives it only one a second. Nobody sees this.
      ...(unseen !== undefined && { opacity: "0.001" }),
    });
    if (unseen !== undefined) {
      frame.dataset["compositor"] = unseen;
      frame.name = unseen;
      frame.setAttribute("aria-hidden", "true");
    }
    const line = new CompositorLine(frame, (data) => {
      if (this.#page === page) this.#onMessage(page, data);
    });
    const keyboard = new KeyboardKeeper(
      frame,
      (request) => {
        // On its way out it has no more time. The keyboard comes back without an answer.
        if (this.#page === page) this.#send({ type: "focus-taken", request });
        else farewell.drop(frame);
      },
      mount,
    );
    const watch = new CompositorWatch(
      (nonce) => this.#send({ type: "ping", nonce }),
      (phase) => {
        // While a graphics card starts anew, reading back from it can take a page many seconds.
        const isCardStarting = [...this.#pending.values()].some(({ again }) => again > 0);
        if (this.#encodes || phase === "hello" || !isCardStarting) this.#stop(stoppedAnswering());
        else this.#closePage(false);
        if (phase !== "hello") process?.hangs();
        // By now everything that hung is out of the way, so that the next one can start.
        if (!this.#stopped) this.#lost();
      },
      undefined,
      () => mount,
    );
    const page: OpenPage = { frame, line, keyboard, watch, saidHello: false };
    this.#page = page;
    this.#pages += 1;
    const begin = () => {
      if (this.#page !== page) return;
      // It says hello once it has loaded, so this has to listen first.
      line.listen(this.#window);
      frame.src = url;
      mount.body.append(frame);
    };
    const rest = process?.restMs ?? 0;
    if (rest > 0) setTimeout(begin, rest);
    else begin();
  }

  /**
   * A picture of a moment with everything in it, at the size of the output. Rejects with
   * `StillFailed` when that cannot be had. The picture belongs to whoever gets it, and lasts, also
   * when the graphics card goes away, see `inMemory`.
   */
  async still(seconds: number): Promise<ImageBitmap> {
    return withoutBlame(
      pageGraphics.intact(
        async () => inMemory(await this.#ask<ImageBitmap>({ type: "still", seconds })),
        (lost) => lost.close(),
      ),
    );
  }

  /**
   * A picture for AI, see `LookSpec`: made, drawn on and encoded in the compositor. Rejects with
   * `StillFailed` when a moment of it has no picture, with which moment as `cell`.
   */
  async look(spec: LookSpec): Promise<LookResult> {
    return withoutBlame(this.#ask<LookResult>({ type: "look", ...spec }));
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
    this.#encodes = true;
    try {
      await this.#ask({ type: "encode-start", config });
    } catch (error) {
      this.#encodes = false;
      throw error;
    }
  }

  /** What a moment looks like, small, see `Glimpse` of the core. Rejects like `still`. */
  async glimpse(seconds: number): Promise<GlimpseAnswer | undefined> {
    return withoutBlame(this.#ask<GlimpseAnswer | undefined>({ type: "glimpse", seconds }));
  }

  /**
   * Over once the frame is in the encoder, with what it looks like where that was asked for.
   * Rejects like `still` when there is no picture, only that WebGL which is held back is "graphics"
   * here, see `withoutBlame`: an export has to tell that from a graphics card that went away.
   */
  async encodeFrame(frame: FrameToEncode): Promise<GlimpseAnswer | undefined | void> {
    return this.#ask<GlimpseAnswer | undefined>({ type: "encode-frame", ...frame });
  }

  async finishEncoding(): Promise<void> {
    await this.#ask({ type: "encode-end" });
    this.#encodes = false;
  }

  /** Over once all frames so far came out of the encoder, which goes on after that. */
  async flushEncoding(): Promise<void> {
    await this.#ask({ type: "encode-flush" });
  }

  /** Asked right away, or once the page says hello, see `#hello`. */
  async #ask<Answer>(question: Request): Promise<Answer> {
    if (this.#stopped !== undefined) throw this.#stopped;
    this.#nextRequest += 1;
    const request = this.#nextRequest;
    return new Promise<Answer>((done, failed) => {
      this.#pending.set(request, {
        question,
        again: 0,
        done: done as (answer: unknown) => void,
        failed,
      });
      if (!this.#page) this.#open();
      if (this.#page?.saidHello) this.#send({ ...question, request } as ToCompositor);
    });
  }

  /** The question an answer is to, which is none any more: an answer of its kind, and only one. */
  #take(request: number, isOne: (type: Request["type"]) => boolean): Pending | undefined {
    const pending = this.#pending.get(request);
    if (!pending || !isOne(pending.question.type)) return undefined;
    this.#pending.delete(request);
    return pending;
  }

  /** The graphics card went away, and what the page had on it. */
  #lost(): void {
    if (this.#encodes) {
      this.#stop(graphicsLost(), true);
      return;
    }
    // Its scenes still run and send pictures: cut off, they would take the next page down as well.
    this.#closePage(true);
    for (const [request, pending] of this.#pending) {
      pending.again += 1;
      if (pending.again <= MOST_AGAIN) continue;
      this.#pending.delete(request);
      pending.failed(graphicsLost());
    }
    // Without a question there is no hurry: the next one opens it.
    if (this.#pending.size > 0) this.#open();
  }

  /** Whatever it was doing ends with it, and so do the scenes in it. */
  dispose(): void {
    this.#stop(new DOMException("Export stopped", "AbortError"), true);
  }

  #onGone = (): void => {
    this.#stop(new WindowClosed());
  };

  /** `isFine` is for a page that still does as it is told, see `#closePage`. */
  #stop(reason: unknown, isFine = false): void {
    this.#stopped ??= reason;
    this.#window.removeEventListener("pagehide", this.#onGone);
    this.#onChunk = undefined;
    this.#onWrong = undefined;
    this.#stopProcess?.();
    this.#closePage(isFine);
    this.#noteOut();
    for (const { failed } of this.#pending.values()) failed(reason);
    this.#pending.clear();
  }

  /**
   * Nothing the page says counts any more. One that is fine stays until its scenes are gone, see
   * `sendAway`, and nobody waits for that. One that hangs or does not make sense goes right now.
   */
  #closePage(isFine: boolean): void {
    const page = this.#page;
    if (!page) return;
    this.#page = undefined;
    page.watch.dispose();
    page.line.stopListening();
    sendAway({
      frame: page.frame,
      farewell,
      send: isFine && page.saidHello ? (message) => page.line.sendAhead(message) : undefined,
      process: this.#options.process,
      gone: () => {
        page.keyboard.dispose();
        this.#pages -= 1;
        this.#noteOut();
      },
    });
    page.line.dispose();
  }

  #noteOut(): void {
    if (this.#stopped !== undefined && this.#pages === 0) this.#out.resolve();
  }

  #send(message: ToCompositor): void {
    this.#page?.line.sendAhead(message);
  }

  /** What the compositor says. */
  #onMessage(page: OpenPage, data: FromCompositor): void {
    if (data.type === "ready") this.#hello(page);
    else if (data.type === "graphics-lost") {
      pageGraphics.cutOff();
      this.#lost();
    } else if (data.type === "pong") page.watch.pong(data.nonce);
    else if (data.type === "focus-checked") page.keyboard.checked(data.request);
    else if (data.type === "needs") void this.#sendFile(data.id);
    else if (data.type === "needs-scene") void this.#sendScene(data.scene, data.revision);
    else if (data.type === "origin-retired") {
      this.#retired.push(data.origin);
      this.#options.onRetired?.(data.origin);
    } else if (data.type === "scene-problem")
      this.#options.heard?.problem(data.layer, data.revision, data.problem);
    else if (data.type === "scene-status") this.#noteScene(data);
    else if (data.type === "still") this.#answer(data);
    else if (data.type === "look") this.#answerLook(data);
    else if (data.type === "encode-answer") this.#answerEncoding(data);
    else if (data.type === "encoded") {
      const chunk = ownChunk(data);
      if (typeof chunk === "string") this.#onWrong?.(chunk);
      else this.#onChunk?.(chunk);
    }
  }

  #noteScene({ layer, status, ran }: Extract<FromCompositor, { type: "scene-status" }>): void {
    const { heard, onHarm } = this.#options;
    heard?.status(layer, status, ran);
    if (ran && isHarm(status)) onHarm?.(ran, status);
  }

  #answerEncoding({
    request,
    failure,
    glimpse,
  }: Extract<FromCompositor, { type: "encode-answer" }>) {
    const pending = this.#take(request, (type) => type === "glimpse" || type.startsWith("encode-"));
    if (failure) pending?.failed(new StillFailed(failure));
    else pending?.done(ownGlimpse(glimpse));
  }

  /** A page that loads for a second time knows nothing, and an export cannot start over by itself. */
  #hello(page: OpenPage): void {
    if (page.saidHello) {
      this.#stop(stoppedAnswering());
      return;
    }
    page.saidHello = true;
    page.watch.ready();
    const { setup, plan, full } = this.#options;
    this.#send({ type: "exporting" });
    const retired = [...(setup.retired ?? []), ...this.#retired];
    this.#send({
      type: "setup",
      ...setup,
      ...pageGraphics.forSetup(),
      ...(this.#retired.length > 0 && { retired }),
    });
    this.#send({ type: "plan", plan, ...(full && { full }) });
    for (const [request, { question }] of this.#pending) {
      this.#send({ ...question, request } as ToCompositor);
    }
  }

  #answer(answer: Extract<FromCompositor, { type: "still" }>): void {
    const pending = this.#take(answer.request, (type) => type === "still");
    if ("image" in answer) {
      if (pending) pending.done(answer.image);
      else answer.image.close();
    } else pending?.failed(new StillFailed(answer.failure));
  }

  /** What came back is checked: only pictures as blobs, and words and numbers, are taken. */
  #answerLook(answer: Extract<FromCompositor, { type: "look" }>): void {
    const pending = this.#take(answer.request, (type) => type === "look");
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
    const page = this.#page;
    const used = plan.layers.some((layer) => filesOfLayer(layer).includes(id));
    const file = used
      ? await media(id).catch(() => undefined)
      : usesFont(plan, id)
        ? await fontFileOf(id, media)
        : undefined;
    // Another page asks for it itself.
    if (this.#page !== page) return;
    this.#send(file ? { type: "file", id, file } : { type: "no-file", id });
  }

  async #sendScene(scene: string, revision: string): Promise<void> {
    const { state, plan, media } = this.#options;
    const page = this.#page;
    const content = await sceneContent(state, plan, { scene, revision }, media);
    if (!content || this.#page !== page) return;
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
    this.#stop(new StillFailed(failure), true);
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
    last: pictureOrigin(sceneOrigins, preview.retiredOrigins),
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
    onHarm: (scene, status) => preview.noteOutcome(scene, status),
    process: preview.process,
  };
}

/**
 * The same for pictures that nobody started: scenes that hung or did harm in this page do not run
 * again for them, and one that hangs now does not start over. An export runs them, and starts them
 * over, since people asked for it and what held a scene up may be over.
 */
export const withoutHung = (
  preview: PreviewStatus,
  options: ExportCompositorOptions,
): ExportCompositorOptions => ({
  ...options,
  setup: { ...options.setup, hung: preview.hungScenes, startsOver: false },
});
