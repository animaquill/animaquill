import type { DecodedChunk } from "../engine/samples.ts";
import type { SoundReader } from "./reader.ts";

/** Right after its end meets its start, a sound goes over from one to the other in this long. */
export const SEAM_SECONDS = 0.005;
/** Sounds up to this long are decoded once and kept: a beat can start over hundreds of times. */
const KEPT_SECONDS = 20;
/** Read around what is needed, in seconds. */
const MARGIN_SECONDS = 0.01;

/** How a source starts over, see `looped`. */
export interface SoundLoop {
  readonly length: number;
  readonly beforeStart: boolean;
}

/** What a source that starts over is known by. */
export const loopedKey = (key: string, { length, beforeStart }: SoundLoop): string =>
  `${key} loop ${length} ${beforeStart}`;

/** The last samples of the media, from its end backwards. */
interface Tail {
  readonly channels: readonly Float32Array[];
}

/**
 * A source that starts over after `length` seconds of it, again and again, both ways: its time goes
 * on where that of the source starts over, and is less than zero before its beginning.
 *
 * Each time around starts on the sample nearest to where it should, so that it never drifts. What
 * the media ends with and what it starts with hardly ever fit together, which clicks: right after
 * the seam, its end goes on backwards for a moment while its start fades in. `beforeStart` says that
 * the clip also shows what is before the first time around, which then starts like the others; one
 * that starts with its media has the start of it as it is.
 */
export function looped(source: SoundReader, length: number, beforeStart = false): SoundReader {
  let tail: Promise<Tail | undefined> | undefined;
  let kept: Promise<readonly DecodedChunk[]> | undefined;

  /** The samples just before the end, which every time around but the first takes along. */
  const readTail = async (): Promise<Tail | undefined> => {
    const from = Math.max(length - SEAM_SECONDS - MARGIN_SECONDS, 0);
    let made: { rate: number; end: number; channels: Float32Array[] } | undefined;
    for await (const { start, rate, channels } of source.read(from, length + MARGIN_SECONDS)) {
      const count = Math.min(Math.round(SEAM_SECONDS * rate), Math.floor((length * rate) / 2));
      made ??= {
        rate,
        end: Math.round(length * rate),
        channels: channels.map(() => new Float32Array(count)),
      };
      for (const [index, samples] of channels.entries()) {
        const into = made.channels[index];
        if (!into) continue;
        for (let back = 0; back < into.length; back += 1)
          into[back] = samples[made.end - 1 - back - start] ?? into[back] ?? 0;
      }
    }
    return made && { channels: made.channels };
  };

  const readAll = async (): Promise<readonly DecodedChunk[]> => {
    const chunks: DecodedChunk[] = [];
    for await (const chunk of source.read(0, length + MARGIN_SECONDS)) chunks.push(chunk);
    return chunks;
  };

  /** A chunk of the media, where it is in one time around: only what is within that. */
  const place = (
    chunk: DecodedChunk,
    lap: number,
    end: Tail | undefined,
  ): DecodedChunk | undefined => {
    const { start, rate } = chunk;
    const first = Math.round(lap * length * rate);
    const count = Math.round((lap + 1) * length * rate) - first;
    const from = Math.max(-start, 0);
    const to = Math.min(chunk.channels[0]?.length ?? 0, count - start);
    if (to <= from) return undefined;
    const isSeam = end !== undefined && (lap !== 0 || beforeStart);
    const channels = chunk.channels.map((samples, index) => {
      const before = isSeam ? end.channels[index] : undefined;
      // Always a copy: chunks get handed over to the thread that plays them.
      const made = samples.slice(from, to);
      if (!before) return made;
      for (let at = 0; at < made.length && start + from + at < before.length; at += 1) {
        const share = (start + from + at + 0.5) / before.length;
        made[at] = (made[at] as number) * share + (before[start + from + at] ?? 0) * (1 - share);
      }
      return made;
    });
    return { start: first + start + from, rate, channels };
  };

  async function* read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    if (!(to > from) || !(length > 0)) return;
    const end = await (tail ??= readTail());
    const all = length <= KEPT_SECONDS ? await (kept ??= readAll()) : undefined;
    for (let lap = Math.floor(from / length); lap * length < to; lap += 1) {
      const start = Math.max(from - lap * length, 0);
      const stop = Math.min(to - lap * length, length);
      if (all) {
        for (const chunk of all) {
          const over = (chunk.start + (chunk.channels[0]?.length ?? 0)) / chunk.rate;
          if (over <= start || chunk.start / chunk.rate >= stop) continue;
          const placed = place(chunk, lap, end);
          if (placed) yield placed;
        }
        continue;
      }
      for await (const chunk of source.read(start, stop)) {
        const placed = place(chunk, lap, end);
        if (placed) yield placed;
      }
    }
  }
  const key = loopedKey(source.key, { length, beforeStart });
  return { key, endless: true, read };
}
