import { buildRenderPlan, type RenderPlan, type SceneSource } from "@animaquill/core";
import {
  hungKey,
  sceneKey,
  type FromCompositor,
  type SceneSetup,
  type SceneStatus,
  type SceneVersion,
  type ToCompositor,
} from "@animaquill/render";
import { pageGraphics } from "../graphics/page-graphics.ts";
import { sceneContent } from "../preview/content.ts";
import { scaledSize } from "../preview/draw-size.ts";
import { KeyboardKeeper } from "../preview/keyboard.ts";
import { CompositorLine } from "../preview/line.ts";
import type { PreviewStatus } from "../preview/status.ts";
import type { StandIn } from "../proxy/proxies.ts";
import { auditionScale, lastMomentOf, type AuditionPlan } from "./plan.ts";

export interface ScreenLinkOptions {
  readonly frame: HTMLIFrameElement;
  readonly setup: SceneSetup;
  /** Why the scene in it does not run by itself, see `PreviewStatus.heldBack`. */
  readonly heldBack?: ReturnType<PreviewStatus["heldBack"]>;
  readonly plan: AuditionPlan;
  readonly media: (hash: string) => Promise<Blob | undefined>;
  /** A smaller copy of a video to decode in its place, as the preview does. */
  readonly standIn: (hash: string) => StandIn | undefined;
  /** What the rest of the page has to know of the scene in it, before it runs and once it stopped. */
  readonly preview: Pick<
    PreviewStatus,
    "noteStarting" | "noteOutcome" | "noteRetired" | "retryHung"
  >;
  /** How the scene in it is doing. */
  readonly onScene: (status: SceneStatus) => void;
  /** Its first picture is there. */
  readonly onShown: () => void;
  /** The graphics card went away with what it had, and nothing more comes: it needs a new frame. */
  readonly onLost: () => void;
  /** Something in it took the keyboard after `leave`. */
  readonly onLateFocus: () => void;
}

const keyOf = ({ scene, revision }: SceneSource): string => sceneKey(scene, revision);

/** How often what goes by itself is told where the sound is. */
const CORRECT_TIME_EVERY_MS = 250;

/**
 * The line to a compositor that shows one thing on its own, in a card or in its details. It has a
 * plan that does not change, and follows the clock of whoever plays it.
 */
export class ScreenLink {
  readonly #options: ScreenLinkOptions;
  readonly #plan: RenderPlan | undefined;
  /** The scene it shows, if that is what it is of. */
  readonly #scene: { readonly layer: string; readonly source: SceneSource } | undefined;
  readonly #failedStandIns = new Set<string>();
  readonly #line: CompositorLine;
  readonly #keyboard: KeyboardKeeper;
  /** The scene stopped for good: here, or somewhere else in the page before this. */
  #isStopped: boolean;
  /** It took the page down before, and waits until people play it. */
  #isHeld: boolean;
  /** How it is doing, as far as anybody said. */
  #status: SceneStatus | undefined;
  #hasLeft = false;
  #serial = 0;
  #ready = false;
  #seconds = 0;
  #playing = false;
  #told: number | undefined;

  constructor(options: ScreenLinkOptions) {
    this.#options = options;
    const { plan } = options;
    const full = buildRenderPlan(plan.state, plan.timeline);
    this.#plan = full && {
      ...full,
      ...scaledSize(full.width, full.height, auditionScale(full)),
    };
    const [scene] = (full?.layers ?? []).flatMap(({ id, source }) =>
      source.kind === "scene" ? [{ layer: id, source }] : [],
    );
    this.#scene = scene;
    this.#isStopped =
      scene !== undefined && options.setup.hung?.has(hungKey(scene.source)) === true;
    this.#isHeld = options.heldBack === "held";
    // There is only one scene in it: this says of which one it is before its compositor can, or
    // nobody would hear of it where the pointer left the card by then.
    this.#line = new CompositorLine(options.frame, this.#onMessage, () =>
      this.#noteScene({ state: "stopped", reason: "flood" }, scene?.source),
    );
    this.#keyboard = new KeyboardKeeper(options.frame, (request) => {
      if (this.#hasLeft) options.onLateFocus();
      else this.#send({ type: "focus-taken", request });
    });
    this.#line.listen();
  }

  /**
   * Nothing it says counts any more. Gives what tells it to leave, if anything is there that hears
   * it. The keyboard still gets taken back from it until `dispose`.
   */
  leave(): ((message: ToCompositor) => void) | undefined {
    this.#line.stopListening();
    this.#hasLeft = true;
    return this.#ready ? (message) => this.#send(message) : undefined;
  }

  dispose(): void {
    this.#keyboard.dispose();
    this.#line.dispose();
  }

  /** Its scene has started and said nothing yet, so it may hang where it runs. */
  get isInDoubt(): boolean {
    return this.#status?.state === "opening";
  }

  /**
   * People play it, and not only the pointer that passes. A scene that stopped runs once more then,
   * as when they retry it in the preview: whatever held it up may be over. One that waits because it
   * took the page down runs here as well, and only here: the preview goes on asking about it. Says
   * whether it can run at all.
   */
  retry(): boolean {
    const scene = this.#scene;
    if (!scene) return true;
    const { heldBack, preview } = this.#options;
    const state = this.#status?.state;
    if (heldBack === "off" || state === "too-new" || state === "unsupported") return false;
    const [wasStopped, wasHeld] = [this.#isStopped, this.#isHeld];
    this.#isStopped = false;
    this.#isHeld = false;
    if (wasStopped) preview.retryHung(scene.source);
    // What it is told first says so, see `#onMessage`.
    if (!this.#ready || (!wasStopped && !wasHeld)) return true;
    this.#noteStarting();
    if (wasStopped) this.#send({ type: "scene-retry", layer: scene.layer });
    if (wasHeld) this.#send({ type: "skip", scenes: this.#skip });
    return true;
  }

  /** The scenes that wait, without the one in here once people play it. */
  get #skip(): readonly string[] {
    const { skip = [] } = this.#options.setup;
    const scene = this.#scene;
    return this.#isHeld || !scene ? skip : skip.filter((key) => key !== keyOf(scene.source));
  }

  /** Where the picture is, and whether time goes on from there. */
  show(seconds: number, playing: boolean, jump: boolean): void {
    this.#seconds = seconds;
    const started = playing && !this.#playing;
    const stopped = !playing && this.#playing;
    this.#playing = playing;
    if (!this.#ready) return;
    this.#noteStarting();
    this.#send({ type: "seek", seconds, jump: jump || !playing });
    const now = performance.now();
    if (stopped) this.#send({ type: "pause" });
    if (!playing) {
      this.#told = undefined;
      return;
    }
    if (!started && !jump && this.#told !== undefined && now - this.#told < CORRECT_TIME_EVERY_MS)
      return;
    this.#told = now;
    const at = performance.timeOrigin + now;
    const until = lastMomentOf(this.#options.plan);
    this.#send({ type: "play", seconds, at, rate: 1, jump: started || jump, until });
  }

  #send(message: ToCompositor): void {
    this.#line.send(message);
  }

  /**
   * Should the scene take the page down, the next opening leaves it out, see `OpeningRecord`: also
   * where it only does so at a moment that it gets to later.
   */
  #noteStarting(): void {
    const { heldBack, preview } = this.#options;
    if (!this.#scene || heldBack === "off" || this.#isStopped || this.#isHeld) return;
    preview.noteStarting([keyOf(this.#scene.source)]);
  }

  #noteScene(status: SceneStatus, ran?: SceneVersion): void {
    if (!this.#scene) return;
    this.#status = status;
    this.#isStopped = status.state === "stopped";
    if (ran) this.#options.preview.noteOutcome(ran, status);
    this.#options.onScene(status);
  }

  /** What the compositor says. */
  #onMessage = (data: FromCompositor): void => {
    if (data.type === "ready") {
      if (!this.#plan) return;
      this.#ready = true;
      const { hung, ...setup } = this.#options.setup;
      this.#send({
        type: "setup",
        ...setup,
        // Unless people asked for it meanwhile, see `retry`.
        skip: this.#skip,
        ...(this.#isStopped && hung && { hung }),
        ...pageGraphics.forSetup(),
      });
      this.#noteStarting();
      this.#send({ type: "plan", plan: this.#plan });
      const playing = this.#playing;
      this.#playing = false;
      this.show(this.#seconds, playing, true);
    } else if (data.type === "needs") void this.#sendFile(data.id);
    else if (data.type === "needs-scene") void this.#sendScene(data.scene, data.revision);
    else if (data.type === "stand-in-failed") {
      this.#failedStandIns.add(data.id);
      void this.#sendFile(data.id);
    } else if (data.type === "scene-status") this.#noteScene(data.status, data.ran);
    else if (data.type === "origin-retired") this.#options.preview.noteRetired(data.origin);
    else if (data.type === "focus-checked") this.#keyboard.checked(data.request);
    else if (data.type === "painted") this.#options.onShown();
    else if (data.type === "graphics-lost") {
      pageGraphics.cutOff();
      this.#options.onLost();
    }
  };

  async #sendFile(id: string): Promise<void> {
    const layers = this.#plan?.layers ?? [];
    // The sandbox runs code from projects, so it only gets what the plan uses.
    const used = layers.find(
      ({ source }) => (source.kind === "image" || source.kind === "video") && source.file === id,
    );
    if (!used) return;
    const standIn =
      used.source.kind === "video" && !this.#failedStandIns.has(id)
        ? this.#options.standIn(id)
        : undefined;
    if (standIn) {
      const { file, width, height } = standIn;
      this.#serial += 1;
      this.#send({ type: "file", id, file, standIn: { width, height, serial: this.#serial } });
      return;
    }
    const file = await this.#options.media(id).catch(() => undefined);
    this.#send(file ? { type: "file", id, file } : { type: "no-file", id });
  }

  async #sendScene(scene: string, revision: string): Promise<void> {
    const { plan, media } = this.#options;
    const content = await sceneContent(plan.state, this.#plan, { scene, revision }, media);
    if (content) this.#send(content.message);
  }
}
