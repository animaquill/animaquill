import { TIME_TOLERANCE } from "@animaquill/core/view";
import { EncodedPacketSink, VideoSampleSink, type InputVideoTrack } from "mediabunny";
import type { VideoSample } from "mediabunny";
import type { ReverseSource, Stretch } from "./reverse-reader.ts";

/** A block starts in one stretch and often ends in the one before, which comes next. */
const KEEP_STRETCHES = 4;

/** Frames are further apart than this, whatever a file says about how exact it is. */
const MOST_ROUNDING = 0.0005;

/** Only when frames start and which ones are key frames: nothing of the pictures gets read. */
const TIMES_ONLY = { metadataOnly: true };

/** A video of a file, to read backwards. */
export function reverseSourceOf(track: InputVideoTrack): ReverseSource<VideoSample> {
  const packets = new EncodedPacketSink(track);
  const sink = new VideoSampleSink(track);
  const stretches = new Map<number, Stretch>();
  let first: Promise<number | undefined> | undefined;
  return {
    async rounding() {
      // Matroska and WebM usually count in milliseconds, which frames at 30 a second do not fit.
      return Math.min(0.5 / (await track.getTimeResolution()), MOST_ROUNDING);
    },
    first() {
      first ??= packets.getFirstKeyPacket(TIMES_ONLY).then((packet) => packet?.timestamp);
      return first;
    },
    async stretchBefore(seconds) {
      const key = await packets.getKeyPacket(seconds - 2 * TIME_TOLERANCE, TIMES_ONLY);
      if (!key) return undefined;
      const known = stretches.get(key.timestamp);
      if (known) return known;
      const times: number[] = [];
      let next: number | undefined;
      const following = packets.packets(key, undefined, TIMES_ONLY);
      try {
        for await (const { timestamp, type } of following) {
          if (next !== undefined && timestamp >= next) break;
          if (type === "key" && timestamp > key.timestamp) next = timestamp;
          // Frames after a key frame that show before it belong to the stretch before.
          else if (timestamp >= key.timestamp) times.push(timestamp);
        }
      } finally {
        await following.return();
      }
      times.sort((a, b) => a - b);
      stretches.set(key.timestamp, times);
      for (const old of stretches.keys()) {
        if (stretches.size <= KEEP_STRETCHES) break;
        stretches.delete(old);
      }
      return times;
    },
    // Not `samples(from, to)`, which only stops once a frame after the end is there: that is ten or so
    // more for each block.
    samples: (times) => sink.samplesAtTimestamps(times),
  };
}
