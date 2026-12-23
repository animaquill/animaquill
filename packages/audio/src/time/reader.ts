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
