import type { SampleReader } from "../engine/decode.ts";
import type { DecodedChunk } from "../engine/samples.ts";

/** Where samples come from: a file, or something worked out from another source. */
export interface SoundReader {
  /** What it is made of: the same key gives the same samples. */
  readonly key: string;
  /** Whether it goes on before 0 as well, and has no end: see `looped`. */
  readonly endless?: boolean;
  /** The samples from `from` up to `to`, in seconds of this source, front to back. */
  read(from: number, to: number): AsyncIterable<DecodedChunk>;
}

/** A file as a source, in its own time. */
export const fileReader = (key: string, file: Blob, read: SampleReader): SoundReader => ({
  key,
  read: (from, to) => read(file, from, to),
});

type Read = (from: number) => AsyncIterable<DecodedChunk>;

/**
 * Reads with `first`, and where that breaks down, from there on with `then`: none of the samples
 * twice, and none left out. Not when `signal` is aborted: nobody listens any more.
 */
export async function* readOn(
  first: Read,
  then: Read,
  from: number,
  signal?: AbortSignal,
): AsyncGenerator<DecodedChunk> {
  let rate = 1;
  /** The frame after the last one that was read. */
  let end: number | undefined;
  try {
    for await (const chunk of first(from)) {
      rate = chunk.rate;
      end = chunk.start + (chunk.channels[0]?.length ?? 0);
      yield chunk;
    }
    return;
  } catch (error) {
    if (signal?.aborted) return;
    console.warn("A sound is read on the page", error);
  }
  for await (const chunk of then(end === undefined ? from : end / rate)) {
    // A read begins with the chunk that its first moment is in, which was partly read before.
    const known = end === undefined ? 0 : Math.max(end - chunk.start, 0);
    if (known === 0) yield chunk;
    else if (known < (chunk.channels[0]?.length ?? 0)) {
      const channels = chunk.channels.map((samples) => samples.slice(known));
      yield { ...chunk, start: chunk.start + known, channels };
    }
  }
}
