import type { Audition, AuditionPlayer } from "../audition/player.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { ResourceItem } from "./catalog.ts";
import type { Resource } from "./resources.ts";

export type StartedBy = "pointer" | "keys";

interface Playing {
  readonly resource: string;
  readonly player: AuditionPlayer;
  readonly by: StartedBy;
}

/** How long the pointer rests on a scene before it moves: passing over it, nothing starts. */
export const REST_MS = 250;

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether there is anything to play of a resource: not of a picture or a font. */
export const plays = ({ data }: Resource<ResourceItem>): boolean =>
  data.kind === "project" &&
  (data.item.kind !== "asset" || ["video", "audio"].includes(data.item.asset.kind));

/** Playing one card of the panel at a time, until the pointer or the keyboard goes elsewhere. */
export class CardAuditions {
  readonly #audition: Pick<Audition, "open">;
  readonly #emitter = new Emitter();
  #playing: Playing | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(audition: Pick<Audition, "open">) {
    this.#audition = audition;
  }

  subscribe = this.#emitter.subscribe;
  /** The one card that plays, if any does. */
  getSnapshot = (): Playing | undefined => this.#playing;

  playerOf(resource: string): AuditionPlayer | undefined {
    return this.#playing?.resource === resource ? this.#playing.player : undefined;
  }

  toggle(resource: Resource<ResourceItem>, by: StartedBy): void {
    if (!plays(resource)) return;
    const player = this.playerOf(resource.id);
    if (!player) this.#start(resource, by, false);
    else if (!player.getSnapshot().playing) player.play();
    else if (by === "keys") this.stop();
    else player.pause();
  }

  /**
   * The pointer is on a card, or on none, and what it started stops. A scene moves by itself then,
   * without stopping what people play, such as the timeline.
   */
  hover(resource: Resource<ResourceItem> | undefined): void {
    this.stop("pointer");
    if (resource?.data.kind !== "project" || resource.data.item.kind !== "scene") return;
    if (reducedMotion() || this.#playing) return;
    this.#timer = setTimeout(() => this.#start(resource, "pointer", true), REST_MS);
  }

  /** Stops it, or only what the pointer or the keys started. */
  stop(by?: StartedBy): void {
    clearTimeout(this.#timer);
    const playing = this.#playing;
    if (!playing || (by !== undefined && playing.by !== by)) return;
    this.#playing = undefined;
    playing.player.dispose();
    this.#emitter.emit();
  }

  /**
   * The card it played on is not where people are any more, or not in the list, as when a search
   * leaves it out or it is deleted.
   */
  left(player: AuditionPlayer): void {
    if (this.#playing?.player === player) this.stop();
  }

  #start(resource: Resource<ResourceItem>, by: StartedBy, aside: boolean): void {
    this.stop();
    if (resource.data.kind !== "project") return;
    const { kind, id } = resource.data.item;
    const player = this.#audition.open({ kind, id }, { loop: aside });
    if (!player) return;
    this.#playing = { resource: resource.id, player, by };
    this.#emitter.emit();
    player.play(aside);
  }
}
