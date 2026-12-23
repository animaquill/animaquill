import type { DecodedChunk } from "../engine/samples.ts";
import { readSamples } from "../engine/decode.ts";

/**
 * Something that has sound: a file, what code made, a timeline inside of a clip, or any of these at
 * another speed.
 */
export interface SoundReader {
  /** The hash of what it has, by which others keep what they worked out from it. */
  readonly key: string;
  /** A stretch of it, in seconds of its own time, going forwards. */
  read(from: number, to: number): AsyncIterable<DecodedChunk>;
}

/** The sound of a file. `key` is the hash of the file. */
export const fileReader = (file: Blob, key: string): SoundReader => ({
  key,
  read: (from, to) => readSamples(file, from, to),
});
