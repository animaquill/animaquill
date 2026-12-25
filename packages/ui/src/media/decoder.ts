import { Decoder } from "@animaquill/audio";

interface Running {
  readonly worker: Worker;
  readonly decoder: Decoder;
  /** It said something, so its file has come and it works. */
  isReady: boolean;
}

/**
 * The worker that decodes the sounds that play, on the timeline and on their own. One for as long as
 * the page is there: it keeps nothing of a project, only what is being read at the moment.
 */
export class DecodeWorker {
  #running: Running | undefined;
  /** It never got to work, such as when its file did not come. */
  #isMissing = false;

  /** Starts it, so that it is there when something plays. Tries again where it did not come before. */
  start(): void {
    this.#isMissing = false;
    this.get();
  }

  /**
   * The one that runs, or a new one after one that broke down. Nothing until it is there, which
   * takes as long as the network does, and nothing where there is none to be had: then sound is
   * decoded on the page, and is not held up by waiting or by trying again each time.
   */
  get(): Decoder | undefined {
    this.#running ??= this.#begin();
    return this.#running?.isReady ? this.#running.decoder : undefined;
  }

  #begin(): Running | undefined {
    if (this.#isMissing || typeof Worker === "undefined") return undefined;
    let worker: Worker;
    try {
      worker = new Worker(new URL("./decode-worker.ts", import.meta.url), { type: "module" });
    } catch (error) {
      console.warn("Sound is decoded on the page", error);
      this.#isMissing = true;
      return undefined;
    }
    const running: Running = { worker, decoder: new Decoder(worker), isReady: false };
    worker.addEventListener("message", () => (running.isReady = true), { once: true });
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      if (this.#running !== running) return;
      this.#running = undefined;
      if (!running.isReady) {
        console.warn("Sound is decoded on the page", event.message);
        this.#isMissing = true;
      }
      worker.terminate();
      running.decoder.fail(new Error(event.message || "the worker that decodes sound stopped"));
    });
    return running;
  }
}
