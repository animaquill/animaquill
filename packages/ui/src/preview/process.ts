import { Emitter } from "../workbench/emitter.ts";

/** By then a process that hung is gone, with the last of what was in it. */
export const REST_AFTER_HANG_MS = 1000;

/** How often something starts that a hang took along: it may be what hangs. */
const MOST_ROUNDS = 2;

/**
 * What all compositors of this page share. Browsers put sandboxed pages of one address into one
 * process, also those that nobody sees, so when one hangs all of them do. That process stays for as
 * long as anything is left in it, and a new compositor starts in there, too, and never says hello,
 * not even once the others are gone. So everything in it has to go before a new one comes: at once,
 * when one of them is found to hang.
 */
export class CompositorProcess {
  readonly #emitter = new Emitter();
  #hungAt = -Infinity;

  /** One of them stopped answering. What hears of it takes its own out of the page right away. */
  hangs(): void {
    this.#hungAt = performance.now();
    this.#emitter.emit();
  }

  onHang = this.#emitter.subscribe;

  /**
   * How long until another one can start, in milliseconds. The preview need not wait: it is the first
   * one there again, once all of them went.
   */
  get restMs(): number {
    return Math.max(0, this.#hungAt + REST_AFTER_HANG_MS - performance.now());
  }

  /**
   * Has something open that nobody needs to be told about when it goes: `open` puts it there and
   * returns what takes it away. It is there again a little after a hang, but not time and again.
   * Returns what ends it.
   */
  keep(open: () => () => void): () => void {
    let rounds = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let close: (() => void) | undefined;
    const start = () => {
      rounds += 1;
      close = open();
    };
    const begin = () => {
      if (this.restMs > 0) timer = setTimeout(start, this.restMs);
      else start();
    };
    const stop = this.onHang(() => {
      close?.();
      close = undefined;
      clearTimeout(timer);
      if (rounds < MOST_ROUNDS) begin();
    });
    begin();
    return () => {
      stop();
      clearTimeout(timer);
      close?.();
    };
  }
}
