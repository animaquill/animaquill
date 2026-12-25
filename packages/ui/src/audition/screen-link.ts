import { buildRenderPlan, type RenderPlan } from "@animaquill/core";
import type { FromCompositor, SceneSetup, ToCompositor } from "@animaquill/render";
import { sceneContent } from "../preview/content.ts";
import { scaledSize } from "../preview/draw-size.ts";
import { KeyboardKeeper } from "../preview/keyboard.ts";
import type { StandIn } from "../proxy/proxies.ts";
import { auditionScale, type AuditionPlan } from "./plan.ts";

export interface ScreenLinkOptions {
  readonly frame: HTMLIFrameElement;
  readonly setup: SceneSetup;
  readonly plan: AuditionPlan;
  readonly media: (hash: string) => Promise<Blob | undefined>;
  /** A smaller copy of a video to decode in its place, as the preview does. */
  readonly standIn: (hash: string) => StandIn | undefined;
  /** Scenes must stay away from there, also in the preview. */
  readonly onRetired: (origin: string) => void;
  /** Its first picture is there. */
  readonly onShown: () => void;
}

/** How often what goes by itself is told where the sound is. */
const CORRECT_TIME_EVERY_MS = 250;

/**
 * The line to a compositor that shows one thing on its own, in a card or in its details. It has a
 * plan that does not change, and follows the clock of whoever plays it.
 */
export class ScreenLink {
  readonly #options: ScreenLinkOptions;
  readonly #plan: RenderPlan | undefined;
  readonly #failedStandIns = new Set<string>();
  readonly #keyboard: KeyboardKeeper;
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
    this.#keyboard = new KeyboardKeeper(options.frame, (request) =>
      this.#send({ type: "focus-taken", request }),
    );
    addEventListener("message", this.#onMessage);
  }

  dispose(): void {
    this.#keyboard.dispose();
    removeEventListener("message", this.#onMessage);
  }

  /** Where the picture is, and whether time goes on from there. */
  show(seconds: number, playing: boolean, jump: boolean): void {
    this.#seconds = seconds;
    const started = playing && !this.#playing;
    const stopped = !playing && this.#playing;
    this.#playing = playing;
    if (!this.#ready) return;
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
    this.#send({ type: "play", seconds, at, rate: 1, jump: started || jump });
  }

  #send(message: ToCompositor): void {
    // The sandbox has no origin of its own to name.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- see above
    this.#options.frame.contentWindow?.postMessage(message, "*");
  }

  /** Reading `data` is what builds a message, so that only happens for what comes from the frame. */
  #onMessage = (event: MessageEvent<FromCompositor>): void => {
    if (event.source !== this.#options.frame.contentWindow) return;
    const { data } = event;
    if (data.type === "ready") {
      if (!this.#plan) return;
      this.#ready = true;
      this.#send({ type: "setup", ...this.#options.setup });
      this.#send({ type: "plan", plan: this.#plan });
      const playing = this.#playing;
      this.#playing = false;
      this.show(this.#seconds, playing, true);
    } else if (data.type === "needs") void this.#sendFile(data.id);
    else if (data.type === "needs-scene") void this.#sendScene(data.scene, data.revision);
    else if (data.type === "stand-in-failed") {
      this.#failedStandIns.add(data.id);
      void this.#sendFile(data.id);
    } else if (data.type === "origin-retired") this.#options.onRetired(data.origin);
    else if (data.type === "focus-checked") this.#keyboard.checked(data.request);
    else if (data.type === "painted") this.#options.onShown();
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
