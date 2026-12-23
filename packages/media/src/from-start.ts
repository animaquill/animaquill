import {
  MPEG_TS,
  VideoSampleSink,
  type Input,
  type InputVideoTrack,
  type VideoSample,
} from "mediabunny";

/**
 * When a file starts, on its own clock, in seconds. The clock of an MPEG transport stream (.ts, .mts)
 * is that of the broadcast or the camera it comes from, so its first frame is at any time at all:
 * ffmpeg starts at 1.4 seconds. In a project a file starts at 0, so everything that reads one takes
 * this off. In the other formats a start after 0 is meant: a video that sets in after its sound.
 */
export async function startOf(input: Input): Promise<number> {
  if ((await input.getFormat()) !== MPEG_TS) return 0;
  const start = await input.getFirstTimestamp();
  return Number.isFinite(start) ? start : 0;
}

/**
 * The same samples with other times. Not an `async function*`, because calling `return` during a
 * `next` has to reach the one it reads from right away, see `FrameSource` in the compositor.
 */
function mapped<S>(
  from: AsyncGenerator<S, void, unknown>,
  change: (sample: S) => S,
): AsyncGenerator<S, void, unknown> {
  const generator = {
    async next(): Promise<IteratorResult<S, void>> {
      const result = await from.next();
      return result.done ? result : { done: false, value: change(result.value) };
    },
    return: (value: void) => from.return(value),
    throw: (error: unknown) => from.throw(error),
    [Symbol.asyncIterator]: () => generator,
  } as AsyncGenerator<S, void, unknown>;
  return generator;
}

/** The frames of a video, with times that count from when its file starts, see `startOf`. */
export class FramesFromStart extends VideoSampleSink {
  readonly #start: number;

  constructor(track: InputVideoTrack, start: number) {
    super(track);
    this.#start = start;
  }

  #shift<S extends VideoSample | null>(sample: S): S {
    if (this.#start !== 0) sample?.setTimestamp(sample.timestamp - this.#start);
    return sample;
  }

  override async getSample(...[timestamp, options]: Parameters<VideoSampleSink["getSample"]>) {
    return this.#shift(await super.getSample(timestamp + this.#start, options));
  }

  override samples(...[from, to, options]: Parameters<VideoSampleSink["samples"]>) {
    const start = this.#start;
    if (start === 0) return super.samples(from, to, options);
    const frames = super.samples(
      from === undefined ? undefined : from + start,
      to === undefined ? undefined : to + start,
      options,
    );
    return mapped(frames, (sample) => this.#shift(sample));
  }

  override samplesAtTimestamps(
    ...[timestamps, options]: Parameters<VideoSampleSink["samplesAtTimestamps"]>
  ) {
    const start = this.#start;
    if (start === 0) return super.samplesAtTimestamps(timestamps, options);
    const moments = (async function* () {
      for await (const timestamp of timestamps) yield timestamp + start;
    })();
    return mapped(super.samplesAtTimestamps(moments, options), (sample) => this.#shift(sample));
  }
}
