import type { FromCompositor } from "@animaquill/render";
import type { CompositorProcess } from "../preview/process.ts";
import { COMPOSITOR_RULES } from "../preview/watch.ts";

export interface HiddenCompositorOptions {
  readonly url: string;
  /** What it shares with all others of the page, see `CompositorProcess`. */
  readonly process?: CompositorProcess;
  /** A new one said hello: the first thing it gets told. */
  readonly onReady?: (frame: HTMLIFrameElement) => void;
}

/** One that is there: where to ask, and what says that it went and nothing comes from it any more. */
export interface HiddenFrame {
  readonly frame: HTMLIFrameElement;
  readonly gone: AbortSignal;
}

/** It did not come up. That says nothing of what it was wanted for. */
export class NoHiddenCompositor extends Error {
  constructor() {
    super("A compositor in the background did not come up");
  }
}

interface Current {
  readonly going: AbortController;
  /** Undefined when it had to go before it said hello. */
  readonly ready: Promise<HiddenFrame | undefined>;
  frame?: HTMLIFrameElement;
}

/**
 * A compositor nobody sees, for what only a sandbox can do while the preview may not be open. It
 * starts when it is first needed and stays. One that does not come up, or stops answering, goes, and
 * whoever asks next gets a new one.
 */
export class HiddenCompositor {
  readonly #options: HiddenCompositorOptions;
  #current: Current | undefined;

  constructor(options: HiddenCompositorOptions) {
    this.#options = options;
    options.process?.onHang(() => this.#let());
  }

  /** The one there is, once it said hello. Rejects with `NoHiddenCompositor` when it never does. */
  async open(): Promise<HiddenFrame> {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- one that had to go makes room for the next
      const opened = await (this.#current ??= this.#start()).ready;
      if (opened) return opened;
    }
  }

  /** It does not answer. Nothing happens when another one took its place already. */
  drop({ frame }: Pick<HiddenFrame, "frame">): void {
    if (this.#current?.frame === frame) this.#let();
  }

  #let(): void {
    const current = this.#current;
    this.#current = undefined;
    current?.going.abort();
  }

  #start(): Current {
    const going = new AbortController();
    const { promise: ready, resolve, reject } = Promise.withResolvers<HiddenFrame | undefined>();
    const current: Current = { going, ready };
    going.signal.addEventListener("abort", () => resolve(undefined), { once: true });
    const begin = () => {
      if (going.signal.aborted) return;
      const frame = this.#frame(going.signal, () => {
        clearTimeout(timer);
        this.#options.onReady?.(frame);
        resolve({ frame, gone: going.signal });
      });
      current.frame = frame;
      const timer = setTimeout(() => {
        reject(new NoHiddenCompositor());
        this.drop({ frame });
      }, COMPOSITOR_RULES.limitMs.hello);
      going.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    };
    const rest = this.#options.process?.restMs ?? 0;
    if (rest > 0) setTimeout(begin, rest);
    else begin();
    return current;
  }

  /** A new one in the page, for as long as it may stay. */
  #frame(going: AbortSignal, onHello: () => void): HTMLIFrameElement {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.tabIndex = -1;
    frame.hidden = true;
    frame.title = "";
    // Anything can write to this page, and reading `data` is what builds a message.
    const onMessage = (event: MessageEvent<FromCompositor>) => {
      if (event.source !== frame.contentWindow || event.data.type !== "ready") return;
      removeEventListener("message", onMessage);
      onHello();
    };
    addEventListener("message", onMessage);
    going.addEventListener(
      "abort",
      () => {
        removeEventListener("message", onMessage);
        frame.remove();
      },
      { once: true },
    );
    frame.src = this.#options.url;
    document.body.append(frame);
    return frame;
  }
}
