import { TIME_TOLERANCE } from "@animaquill/core/view";
import { FramesFromStart } from "@animaquill/media/from-start";
import { EncodedPacketSink, type InputVideoTrack } from "mediabunny";
import type { VideoSample } from "mediabunny";
import type { ReverseSource, Stretch } from "./reverse-reader.ts";

/** A block starts in one stretch and often ends in the one before, which comes next. */
const KEEP_STRETCHES = 4;

/** Frames are further apart than this, whatever a file says about how exact it is. */
const MOST_ROUNDING = 0.0005;

/** Only when frames start and which ones the file calls key frames: nothing of the pictures gets read. */
const TIMES_ONLY = { metadataOnly: true };

/**
 * Key frames that a decoder can start at, by what is in them. A file may call others by that name: in
 * an H.264 video with open GOPs, Chrome can only start at the first of them, so to read a few frames
 * in front of any other one takes decoding everything up to there.
 */
export const REAL_KEYS = { verifyKeyPackets: true };

/** Frames that decode along with each other, and up to where that is known. */
interface KnownStretch {
  readonly from: number;
  readonly to: number;
  readonly times: Stretch;
}

/**
 * A video of a file that starts at `start` on its own clock, to read backwards, see `startOf`.
 * `found` hears how many frames each stretch has that it comes by.
 */
export function reverseSourceOf(
  track: InputVideoTrack,
  start: number,
  found?: (frames: number) => void,
): ReverseSource<VideoSample> {
  const packets = new EncodedPacketSink(track);
  const sink = new FramesFromStart(track, start);
  let known: readonly KnownStretch[] = [];
  let first: Promise<number | undefined> | undefined;
  return {
    async rounding() {
      // Matroska and WebM usually count in milliseconds, which frames at 30 a second do not fit.
      return Math.min(0.5 / (await track.getTimeResolution()), MOST_ROUNDING);
    },
    first() {
      first ??= packets
        .getFirstKeyPacket(REAL_KEYS)
        .then((packet) => (packet ? packet.timestamp - start : undefined));
      return first;
    },
    async stretchBefore(seconds) {
      const moment = seconds + start - 2 * TIME_TOLERANCE;
      const there = known.find(({ from, to }) => from <= moment && moment < to);
      if (there) return there.times;
      const key = await packets.getKeyPacket(moment, REAL_KEYS);
      if (!key) return undefined;
      const from = key.timestamp;
      let to = Number.POSITIVE_INFINITY;
      const times: number[] = [];
      const following = packets.packets(key, undefined, TIMES_ONLY);
      try {
        for await (const { timestamp, type } of following) {
          if (timestamp >= to) break;
          // None of those before the moment is a real one. Whether this one is nobody has to know.
          if (type === "key" && timestamp > moment) to = timestamp;
          // Frames after a key frame that show before it belong to the stretch before.
          else if (timestamp >= from) times.push(timestamp);
        }
      } finally {
        await following.return();
      }
      const stretch = times.toSorted((a, b) => a - b).map((time) => time - start);
      const others = known.filter((other) => other.from !== from).slice(0, KEEP_STRETCHES - 1);
      known = [{ from, to, times: stretch }, ...others];
      found?.(stretch.length);
      return stretch;
    },
    // Not `samples(from, to)`, which only stops once a frame after the end is there: that is ten or so
    // more for each block.
    samples: (times) =>
      // Taking the start off and putting it back can come out a hair before the frame.
      sink.samplesAtTimestamps(start === 0 ? times : times.map((time) => time + TIME_TOLERANCE)),
  };
}
