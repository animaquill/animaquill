import type { DecodedChunk } from "../engine/samples.ts";

/** Something to read samples from: a file, or what is made of one. Times are its own, in seconds. */
export interface SoundReader {
  /** Says what its samples are, for keeping what is worked out of them. */
  readonly key: string;
  /** Any part of it, forwards. The first chunk can start earlier and the last one end later. */
  read(from: number, to: number): AsyncIterable<DecodedChunk>;
}

/** So much is read forwards at a time, and turned around in memory. */
const BLOCK_SECONDS = 2;

/** The frames of a chunk from one up to another, the last one first, with where they are now. */
function turned(chunk: DecodedChunk, from: number, to: number, pivot: number): DecodedChunk {
  const { start, rate, channels } = chunk;
  return {
    start: pivot - to,
    rate,
    channels: channels.map((samples) => samples.subarray(from - start, to - start).toReversed()),
  };
}

/**
 * A sound backwards from a moment of it on: that moment is where the time of this one is zero, and
 * what comes after it has a time before zero. The first sample from there on is the last one before
 * the moment, not the one at it: a stretch played backwards has the samples that it has forwards.
 *
 * Decoders only go forwards, so it reads blocks from the end, and hands each out turned around. The
 * blocks lie on whole seconds of the sound itself: where a read starts changes none of its samples.
 * For that, the reader has to have each sample at the same place however it gets there, see
 * `engine/place.ts` for files.
 */
export function backwards(source: SoundReader, moment = 0): SoundReader {
  return {
    key: `backwards(${moment},${source.key})`,
    async *read(from, to) {
      if (!(to > from)) return;
      const top = moment - from;
      const bottom = moment - to;
      for (let block = Math.ceil(top / BLOCK_SECONDS) - 1; ; block -= 1) {
        const begin = block * BLOCK_SECONDS;
        const end = begin + BLOCK_SECONDS;
        // Before its start the sound has nothing, however far somebody reads.
        if (end <= Math.max(bottom, 0)) return;
        const parts: DecodedChunk[] = [];
        for await (const chunk of source.read(Math.max(begin, bottom), Math.min(end, top))) {
          const { start, rate, channels } = chunk;
          // Chunks reach over the ends of a block: each frame comes from the block it is in.
          const first = Math.max(start, Math.round(Math.max(begin, bottom) * rate));
          const last = Math.min(
            start + (channels[0]?.length ?? 0),
            Math.round(Math.min(end, top) * rate),
          );
          if (last > first) parts.push(turned(chunk, first, last, Math.round(moment * rate)));
        }
        yield* parts.toReversed();
      }
    },
  };
}
