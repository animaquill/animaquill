/**
 * Hands over to the page what a microphone gives, block by block, each with its moment on the clock
 * of the context, see `TakeTape`. A module of the audio thread, loaded from the editor's own
 * address, because the editor runs no scripts from elsewhere.
 */
import type { TakeBlock } from "./take.ts";

/** What an audio worklet has, which the DOM types leave out. */
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options?: unknown) => AudioWorkletProcessor,
): void;

/** About a fiftieth of a second: often enough for a meter, and few enough messages. */
const BLOCK_FRAMES = 1024;
const QUANTUM_FRAMES = 128;

class Microphone extends AudioWorkletProcessor {
  #samples = new Float32Array(BLOCK_FRAMES);
  #filled = 0;
  #frame = 0;
  #open = true;

  constructor() {
    super();
    this.port.addEventListener("message", () => (this.#open = false));
    this.port.start();
  }

  process(inputs: Float32Array[][]): boolean {
    // Nothing comes in while a device is on its way: that is silence, and time goes on.
    const input = inputs[0]?.[0];
    const length = input?.length ?? QUANTUM_FRAMES;
    if (this.#filled === 0) this.#frame = currentFrame;
    if (input) this.#samples.set(input, this.#filled);
    this.#filled += length;
    if (this.#filled + length > BLOCK_FRAMES) {
      const block: TakeBlock = {
        frame: this.#frame,
        samples: this.#samples.subarray(0, this.#filled),
      };
      this.port.postMessage(block, [this.#samples.buffer]);
      this.#samples = new Float32Array(BLOCK_FRAMES);
      this.#filled = 0;
    }
    return this.#open;
  }
}

registerProcessor("aq-microphone", Microphone);
