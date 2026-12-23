import { EncodedPacketSink, type EncodedPacket, type InputAudioTrack } from "mediabunny";

/**
 * Where the samples of a file are when it is read from the middle. A decoder counts from the packet
 * it starts with, so all of a read is off when that packet is: by up to a millisecond in files that
 * keep time in milliseconds (Matroska and WebM), and by a whole packet for Vorbis. Reads that meet,
 * as for a sound played backwards, would then not fit together.
 */

/** Read this much more at both ends, because samples turn out to be earlier or later than asked. */
export const PLACE_MARGIN = 0.1;

const TIMES_ONLY = { metadataOnly: true };
/** What the times in a file are off by, in its own units: half of one each, and a bit. */
const ROUNDING = 1.5;
/** Several times that are rounded say more than one: so much before a packet, and so many after it. */
const AROUND_SECONDS = 0.1;
const AROUND_PACKETS = 3;

const viewOf = (data: AllowSharedBufferSource) =>
  ArrayBuffer.isView(data)
    ? new DataView(data.buffer, data.byteOffset, data.byteLength)
    : new DataView(data);

/**
 * All packets of a codec have a multiple of this many samples, as far as that is known. It is longer
 * than what milliseconds are off by. Not for Vorbis, see `vorbisSizes`.
 */
function gridOf(codec: string | null, description: AllowSharedBufferSource | undefined) {
  if (codec === "aac") return 1024;
  if (codec === "mp3") return 576;
  // 2.5 milliseconds.
  if (codec === "opus") return 120;
  if (codec === "flac" && description && description.byteLength >= 12) {
    // The smallest and the largest block, after "fLaC" and the head of the first part.
    const view = viewOf(description);
    const smallest = view.getUint16(8);
    if (smallest === view.getUint16(10)) return smallest;
  }
  return undefined;
}

/**
 * How many samples a packet of Vorbis can have, going by the two sizes of blocks in its headers: a
 * packet has half of its block, or less where the block before it has the other size.
 */
export function vorbisSizes(description: AllowSharedBufferSource): readonly number[] | undefined {
  const view = viewOf(description);
  // Three headers, after how long the first two are, in bytes that go on while they are 255.
  let at = 1;
  for (let header = 0; header < 2; header += 1) {
    while (at < view.byteLength && view.getUint8(at) === 255) at += 1;
    at += 1;
  }
  if (at + 28 >= view.byteLength) return undefined;
  const sizes = view.getUint8(at + 28);
  const small = 2 ** (sizes & 15);
  const large = 2 ** (sizes >> 4);
  return [small / 2, (small + large) / 4, large / 2];
}

/**
 * A time that the file rounded, as it was: a whole number of steps after the first one. Times that
 * are further off than rounding explains stay, there is a gap in the sound.
 */
export function unrounded(time: number, first: number, step: number, rounding: number): number {
  const exact = first + Math.round((time - first) / step) * step;
  return Math.abs(exact - time) <= rounding ? exact : time;
}

/**
 * One of several times next to each other that the file rounded, much closer to what it was. The
 * packets between them have one of these lengths, so each of the others says what that one was, up
 * to its own rounding.
 */
export function settled(times: readonly number[], index: number, lengths: readonly number[]) {
  let place = 0;
  const places = times.map((time, at) => {
    const length = time - (times[at - 1] ?? time);
    const distance = (one: number) => Math.abs(one - length);
    if (at > 0) place += lengths.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    return place;
  });
  const off = times.map((time, at) => time - (places[at] as number));
  return (places[index] as number) + (Math.min(...off) + Math.max(...off)) / 2;
}

/** The times of the packets around one, and which of them is the one after it. */
async function timesAround(sink: EncodedPacketSink, packet: EncodedPacket, first: EncodedPacket) {
  const { timestamp } = packet;
  const begin = (await sink.getPacket(timestamp - AROUND_SECONDS, TIMES_ONLY)) ?? first;
  const times: number[] = [];
  let next = -1;
  const packets = sink.packets(begin, undefined, TIMES_ONLY);
  for await (const { timestamp: time } of packets) {
    if (next < 0 && time > timestamp) next = times.length;
    times.push(time);
    if (next >= 0 && times.length >= next + AROUND_PACKETS) break;
  }
  return { times, next };
}

/** Says how many seconds later than the decoder has them the samples are, for a read from a moment. */
export async function placing(
  track: InputAudioTrack,
): Promise<((from: number) => Promise<number>) | undefined> {
  const codec = await track.getCodec();
  const rate = await track.getSampleRate();
  const resolution = await track.getTimeResolution();
  const isExact = resolution % rate === 0;
  if (isExact && codec !== "vorbis") return undefined;
  const description = (await track.getDecoderConfig())?.description;
  const sink = new EncodedPacketSink(track);
  const first = await sink.getFirstKeyPacket(TIMES_ONLY);
  if (!first) return undefined;
  const preRoll = (await track.getPreRollDuration()) ?? 0;
  /** The packet that `AudioSampleSink` starts with. */
  const startOf = async (from: number) => {
    const at = (await sink.getPacket(from, TIMES_ONLY))?.timestamp ?? from;
    return (await sink.getKeyPacket(at - preRoll, TIMES_ONLY)) ?? first;
  };
  // It counts in whole samples from there on.
  const whole = (seconds: number) => Math.round(seconds * rate) / rate;
  const start0 = whole(first.timestamp);
  const rounding = ROUNDING / resolution;

  if (codec !== "vorbis") {
    const grid = gridOf(codec, description);
    if (!grid) return undefined;
    const step = grid / (codec === "opus" ? 48_000 : rate);
    return async (from) => {
      const { timestamp } = await startOf(from);
      return whole(unrounded(timestamp, start0, step, rounding)) - whole(timestamp);
    };
  }

  // The first packet of a decoder gives no samples: what comes out first is of the second one, but
  // has the time of the first. So it is from the start of the file too, which is what counts.
  const sizes = description && vorbisSizes(description);
  if (!sizes) return undefined;
  const lengths = sizes.map((size) => size / rate);
  const step = Math.min(...lengths) / 2;
  const afterOf = async (packet: EncodedPacket) => {
    const { times, next } = await timesAround(sink, packet, first);
    if (next < 0) return undefined;
    return isExact ? times[next] : settled(times, next, lengths);
  };
  const second = await afterOf(first);
  return async (from) => {
    const start = await startOf(from);
    const after = await afterOf(start);
    if (after === undefined || second === undefined) return 0;
    const samples = isExact ? after : unrounded(after, second, step, rounding);
    return whole(start0 + samples - second) - whole(start.timestamp);
  };
}
