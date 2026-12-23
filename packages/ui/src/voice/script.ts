import type { WindowMemory } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { projectKeyOf, type ProjectSession } from "../workbench/session.ts";

/** What people read out while they record, for the open project, as long as the window is there. */
export class VoiceScript {
  readonly #memory: WindowMemory;
  readonly #session: ProjectSession;
  readonly #emitter = new Emitter();

  constructor(memory: WindowMemory, session: ProjectSession) {
    this.#memory = memory;
    this.#session = session;
    session.subscribe(() => this.#emitter.emit());
  }

  subscribe = this.#emitter.subscribe;

  get #key(): string | undefined {
    const { store } = this.#session;
    return store && `voice.script.${projectKeyOf(store)}`;
  }

  getSnapshot = (): string => (this.#key && this.#memory.read(this.#key)) ?? "";

  write(text: string): void {
    if (this.#key) this.#memory.write(this.#key, text);
    this.#emitter.emit();
  }
}

/**
 * Moves a script on as people read it out, by its characters and not its lines: `perMinute` of
 * them. Where people scroll to by hand is where it goes on from. Returns how to stop.
 */
export function scrollAlong(element: HTMLTextAreaElement, perMinute: () => number): () => void {
  const style = getComputedStyle(element);
  const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
  let at = element.scrollTop;
  let shown = at;
  let before = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    if (Math.abs(element.scrollTop - shown) > 1) at = element.scrollTop;
    const characters = element.value.length;
    const height = element.scrollHeight - padding;
    if (characters > 0) at += ((now - before) / 60_000) * perMinute() * (height / characters);
    before = now;
    element.scrollTop = at;
    shown = element.scrollTop;
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
