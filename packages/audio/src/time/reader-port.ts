import type { DecodedChunk } from "../engine/samples.ts";
import type { MixPort } from "../mix-port.ts";
import type { SoundReader } from "./reader.ts";

/*
 * A `SoundReader` on the other side of a port: decoding and changing the speed go on in a worker,
 * and whoever plays or mixes the sound reads it here as any other. It gets asked for one chunk after
 * the other, so that nothing piles up where the reading is slower.
 */

type Ask =
  | { readonly kind: "read"; readonly ask: number; readonly from: number; readonly to: number }
  | { readonly kind: "next"; readonly ask: number }
  | { readonly kind: "stop"; readonly ask: number };

type Answer =
  | { readonly kind: "chunk"; readonly ask: number; readonly chunk: DecodedChunk }
  | { readonly kind: "end"; readonly ask: number }
  | { readonly kind: "failed"; readonly ask: number; readonly message: string };

/**
 * Lets the other side of `port` read `reader`. Gives what ends that: the reads that go on are over,
 * so that no decoder stays open where the other side is gone or cannot say so any more.
 */
export function offerReader(port: MixPort, reader: SoundReader): () => void {
  const reads = new Map<number, AsyncIterator<DecodedChunk>>();
  let isOver = false;
  const answer = (message: Answer, transfer?: Transferable[]) =>
    port.postMessage(message, transfer);
  const failed = (ask: number, error: unknown) => {
    reads.delete(ask);
    answer({ kind: "failed", ask, message: error instanceof Error ? error.message : `${error}` });
  };
  const stop = (ask: number) => {
    const read = reads.get(ask);
    reads.delete(ask);
    void read?.return?.().catch(() => undefined);
  };
  const next = async (ask: number) => {
    const read = reads.get(ask);
    if (!read) return;
    try {
      const { value, done } = await read.next();
      if (!reads.has(ask)) return;
      if (done) {
        reads.delete(ask);
        answer({ kind: "end", ask });
        return;
      }
      // Copies: the chunk may belong to someone who keeps it.
      const chunk = { ...value, channels: value.channels.map((channel) => channel.slice()) };
      answer(
        { kind: "chunk", ask, chunk },
        chunk.channels.map((channel) => channel.buffer),
      );
    } catch (error) {
      failed(ask, error);
    }
  };
  port.addEventListener("message", ({ data }: MessageEvent<Ask>) => {
    if (isOver) return;
    if (data.kind === "read") {
      try {
        reads.set(data.ask, reader.read(data.from, data.to)[Symbol.asyncIterator]());
      } catch (error) {
        failed(data.ask, error);
      }
    } else if (data.kind === "next") void next(data.ask);
    else stop(data.ask);
  });
  return () => {
    isOver = true;
    for (const ask of reads.keys()) stop(ask);
  };
}

/** The reader that the other side of `port` offers, with the `key` and `endless` that it has. */
export class RemoteReader implements SoundReader {
  readonly key: string;
  readonly endless: boolean;
  readonly #port: MixPort;
  readonly #waiting = new Map<
    number,
    { resolve: (chunk: DecodedChunk | undefined) => void; reject: (error: Error) => void }
  >();
  #asks = 0;
  #failed: Error | undefined;

  constructor(port: MixPort, key: string, endless = false) {
    this.#port = port;
    this.key = key;
    this.endless = endless;
    port.addEventListener("message", ({ data }: MessageEvent<Answer>) => {
      const waiting = this.#waiting.get(data.ask);
      if (!waiting) return;
      this.#waiting.delete(data.ask);
      if (data.kind === "failed") waiting.reject(new Error(data.message));
      else waiting.resolve(data.kind === "chunk" ? data.chunk : undefined);
    });
  }

  /** The other side is gone: who waits for it, or asks from now on, gets this. */
  fail(error: Error): void {
    this.#failed = error;
    for (const { reject } of this.#waiting.values()) reject(error);
    this.#waiting.clear();
  }

  async *read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    this.#asks += 1;
    const ask = this.#asks;
    const send = (message: Ask) => this.#port.postMessage(message, []);
    let over = false;
    if (this.#failed) throw this.#failed;
    send({ kind: "read", ask, from, to });
    try {
      while (true) {
        if (this.#failed) throw this.#failed;
        const chunk = await new Promise<DecodedChunk | undefined>((resolve, reject) => {
          this.#waiting.set(ask, { resolve, reject });
          send({ kind: "next", ask });
        });
        if (!chunk) {
          over = true;
          return;
        }
        yield chunk;
      }
    } finally {
      if (!over && !this.#failed) send({ kind: "stop", ask });
    }
  }
}
