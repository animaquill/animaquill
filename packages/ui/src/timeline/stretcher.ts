import type { MixPort } from "@animaquill/audio";
import { Stretcher } from "@animaquill/audio/time";

/** The worker that changes speeds for a preview, started when it is first needed. */
export class StretchWorker {
  #running: { readonly worker: Worker; readonly stretcher: Stretcher } | undefined;

  /** The one that runs, or a new one after one that broke down. */
  get(): Stretcher {
    if (this.#running) return this.#running.stretcher;
    const worker = new Worker(new URL("./stretch-worker.ts", import.meta.url), { type: "module" });
    const stretcher = new Stretcher(worker as unknown as MixPort);
    this.#running = { worker, stretcher };
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      if (this.#running?.worker === worker) this.#stop(event.message);
    });
    return stretcher;
  }

  stop(): void {
    this.#stop("the sound of the preview is closed");
  }

  #stop(why: string): void {
    const running = this.#running;
    this.#running = undefined;
    running?.stretcher.fail(new Error(why || "the worker that changes speeds stopped"));
    running?.worker.terminate();
  }
}
