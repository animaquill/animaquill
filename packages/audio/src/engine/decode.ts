import { startOf } from "@animaquill/media/from-start";
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from "mediabunny";
import { PLACE_MARGIN, placing } from "./place.ts";
import type { DecodedChunk } from "./samples.ts";

/** Reads a file from `from` up to `to`, in seconds of it, as chunks of samples. */
export type SampleReader = (file: Blob, from: number, to: number) => AsyncIterable<DecodedChunk>;

/**
 * Decodes bit by bit, because an hour of decoded sound would not fit in memory. Works in a worker
 * too, where there is no `AudioBuffer`: the samples are the same that `AudioBufferSink` gives. Each
 * one is where it is when the file is read from its start, wherever a read starts, see `place.ts`.
 */
export async function* readSamples(
  file: Blob,
  fromStart: number,
  toStart: number,
): AsyncGenerator<DecodedChunk> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw new Error("Cannot decode this sound");
    // On the clock of the file, which need not start at 0.
    const start = await startOf(input);
    const [from, to] = [fromStart + start, toStart + start];
    const lateFrom = await placing(track);
    const margin = lateFrom ? PLACE_MARGIN : 0;
    const late = (await lateFrom?.(from - margin)) ?? 0;
    const sink = new AudioSampleSink(track);
    for await (const sample of sink.samples(from - margin, to + margin)) {
      let chunk: DecodedChunk;
      try {
        const place = sample.timestamp + late;
        // Only what was asked for: the margin is there to find it.
        if (margin > 0 && place + sample.duration <= from) continue;
        if (margin > 0 && place >= to) break;
        const channels: Float32Array[] = [];
        for (let plane = 0; plane < sample.numberOfChannels; plane += 1) {
          const data = new Float32Array(sample.numberOfFrames);
          sample.copyTo(data, { planeIndex: plane, format: "f32-planar" });
          channels.push(data);
        }
        const rate = sample.sampleRate;
        chunk = { start: Math.round((place - start) * rate), rate, channels };
      } finally {
        sample.close();
      }
      yield chunk;
    }
  } finally {
    input.dispose();
  }
}
