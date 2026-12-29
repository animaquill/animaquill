import type { FromCompositor, ToCompositor } from "@animaquill/render";
import { listenToPage, PageClock, pageTime, type PageAround } from "@animaquill/scene";
import { ForeignMessages } from "./foreign.ts";

/**
 * All there is between the editor and one compositor. Every compositor that runs scenes gets spoken
 * to through one of these, because a scene can write to the page around its compositor as easily as
 * to the compositor: here one that goes on doing so is found out, and taken away.
 */
export class CompositorLine {
  readonly #frame: HTMLIFrameElement;
  readonly #heard: (message: FromCompositor) => void;
  readonly #foreign: ForeignMessages;
  #stop: (() => void) | undefined;
  /** What the compositor said hello with, if anything. */
  #port: MessagePort | undefined;
  /** What time it is there, and before when its page cannot have begun. */
  #clock = new PageClock();
  #began = pageTime();

  /**
   * `heard` gets what the compositor says, and nothing that anybody else does. `flooded` hears at
   * once that one of its scenes has to go for all it writes here, and hears it once for each. What
   * the compositor has to say of that comes behind all of it.
   */
  constructor(
    frame: HTMLIFrameElement,
    heard: (message: FromCompositor) => void,
    flooded?: () => void,
  ) {
    this.#frame = frame;
    this.#heard = heard;
    let known = 0;
    this.#foreign = new ForeignMessages(
      () => frame.contentWindow,
      (eviction) => {
        this.sendAhead({ type: "evict", ...eviction });
        if (eviction.sender <= known) return;
        known = eviction.sender;
        flooded?.();
      },
    );
  }

  /**
   * On the page that the frame is in: this one, or a window of its own. The compositor says hello
   * once it has loaded, so this has to come before that.
   */
  listen(page: PageAround = globalThis): void {
    this.#stop = listenToPage(page, this.#onMessage);
  }

  /** Nothing it says counts any more. It can still be told something. */
  stopListening(): void {
    this.#stop?.();
  }

  /** What was said until now still gets there. */
  dispose(): void {
    this.stopListening();
    this.#port?.close();
  }

  /**
   * Behind everything that waits at its window already, by whoever it is. The compositor counts on
   * that: before it draws, it hears all that was said until then, see `heard` there. A time in it is
   * one of this page, and gets there as one of its own.
   */
  send(message: ToCompositor): void {
    if (message.type === "ping") this.#clock.asked(message.nonce);
    const said =
      message.type === "play" ? { ...message, at: this.#clock.there(message.at) } : message;
    // The sandbox has no origin of its own to name.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- see above
    this.#frame.contentWindow?.postMessage(said, "*");
  }

  /**
   * On a line of its own, past all that waits at its window. Messages to a window in another process
   * go through that of the browser, one after the other for all of them: behind a scene that writes
   * large ones to this page they take seconds. In which order it hears this and what `send` says is
   * left open.
   */
  sendAhead(message: ToCompositor): void {
    if (!this.#port) {
      this.send(message);
      return;
    }
    // A port goes to whoever has the other end, and has no origin to name.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- see above
    this.#port.postMessage(message);
  }

  /** Reading `data` is what builds a message, so that only happens for what the compositor says. */
  #onMessage = (event: MessageEvent<FromCompositor>): void => {
    const { source } = event;
    if (!source || source !== this.#frame.contentWindow) {
      this.#foreign.note(source);
      return;
    }
    // Something that this page cannot read has nothing in it. A compositor never says that.
    if (event.type === "messageerror") return;
    const { data } = event;
    if (data.type === "ready") {
      // A page that loaded again has another one, and nobody is at the end of the old one any more.
      this.#port?.close();
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- not every message has them
      this.#port = event.ports?.[0];
      // It has another clock too.
      this.#clock = new PageClock(this.#began);
      this.#began = pageTime();
      this.#clock.showed(data.clock);
    } else if (data.type === "pong") this.#clock.showed(data.clock, data.nonce);
    this.#heard(data);
  };
}
