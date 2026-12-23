import { textAt, type PictureFormat } from "./picture-format.ts";

/** A picture that moves: a GIF, or a WebP, PNG or AVIF with several frames. */
export interface Animation {
  /** The media type to decode it as. */
  readonly type: string;
  /** Milliseconds that each frame shows. Two at least. */
  readonly delays: readonly number[];
}

/** Browsers show a frame that says it takes this long or less for longer: old files say 0. */
const SHORTEST_MS = 10;
const INSTEAD_MS = 100;

/** How long a frame really shows, as in every browser. */
const shownFor = (ms: number): number => (ms > SHORTEST_MS ? ms : INSTEAD_MS);

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The bytes of a table of colors, from the byte that says how large it is. */
const colorTable = (flags: number): number => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);

function gifDelays(bytes: Uint8Array): readonly number[] {
  const view = viewOf(bytes);
  const delays: number[] = [];
  let delay = 0;
  let at = 13 + colorTable(bytes[10] ?? 0);
  const skipBlocks = () => {
    while (at < bytes.length && bytes[at] !== 0) at += (bytes[at] ?? 0) + 1;
    at += 1;
  };
  while (at + 10 < bytes.length) {
    const kind = bytes[at];
    if (kind === 0x21) {
      if (bytes[at + 1] === 0xf9) delay = view.getUint16(at + 4, true) * 10;
      at += 2;
      skipBlocks();
    } else if (kind === 0x2c) {
      delays.push(delay);
      delay = 0;
      at += 11 + colorTable(bytes[at + 9] ?? 0);
      skipBlocks();
    } else break;
  }
  return delays;
}

function pngDelays(bytes: Uint8Array): readonly number[] {
  const view = viewOf(bytes);
  const delays: number[] = [];
  let moves = false;
  for (let at = 8; at + 8 <= bytes.length; at += view.getUint32(at) + 12) {
    const kind = textAt(bytes, at + 4, 4);
    if (kind === "acTL") moves = true;
    // What says that it moves comes before the picture, or it does not.
    else if (kind === "IDAT" && !moves) return [];
    else if (kind === "fcTL" && at + 32 <= bytes.length) {
      delays.push((1000 * view.getUint16(at + 28)) / (view.getUint16(at + 30) || 100));
    }
  }
  return delays;
}

function webpDelays(bytes: Uint8Array): readonly number[] {
  const view = viewOf(bytes);
  const delays: number[] = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    if (textAt(bytes, at, 4) === "ANMF" && at + 24 <= bytes.length)
      delays.push(view.getUint32(at + 20, true) & 0xffffff);
    at += 8 + size + (size % 2);
  }
  return delays;
}

/** The boxes of an ISO file from one place to another, by kind, with where their content is. */
function* boxesIn(view: DataView, from: number, to: number) {
  for (let at = from; at + 8 <= to;) {
    const size = view.getUint32(at);
    // 0 goes on to the end. Larger than 4 GB, which 1 is for, is no picture.
    const end = size === 0 ? to : at + size;
    if (size === 1 || end < at + 8 || end > to) return;
    const kind = String.fromCharCode(...[4, 5, 6, 7].map((index) => view.getUint8(at + index)));
    yield { kind, from: at + 8, to: end };
    at = end;
  }
}

function avifDelays(bytes: Uint8Array): readonly number[] {
  const view = viewOf(bytes);
  const inside = (box: { readonly from: number; readonly to: number }, ...kinds: string[]) => {
    let found: { readonly from: number; readonly to: number } | undefined = box;
    for (const wanted of kinds) {
      found = found && [...boxesIn(view, found.from, found.to)].find(({ kind }) => kind === wanted);
    }
    return found;
  };
  const movie = inside({ from: 0, to: bytes.length }, "moov");
  if (!movie) return [];
  for (const track of boxesIn(view, movie.from, movie.to)) {
    const media = track.kind === "trak" ? inside(track, "mdia") : undefined;
    const handler = media && inside(media, "hdlr");
    // The transparency of the pictures is a track of its own, of another kind.
    if (!media || !handler || textAt(bytes, handler.from + 8, 4) !== "pict") continue;
    const header = inside(media, "mdhd");
    const times = inside(media, "minf", "stbl", "stts");
    if (!header || !times) return [];
    const scale = view.getUint32(header.from + (view.getUint8(header.from) === 1 ? 20 : 12));
    const count = view.getUint32(times.from + 4);
    const delays: number[] = [];
    for (let at = times.from + 8; at + 8 <= times.to && delays.length < MAX_FRAMES; at += 8) {
      if ((at - times.from - 8) / 8 >= count) break;
      const frames = Math.min(view.getUint32(at), MAX_FRAMES);
      const ms = (1000 * view.getUint32(at + 4)) / (scale || 1);
      for (let frame = 0; frame < frames; frame += 1) delays.push(ms);
    }
    return delays;
  }
  return [];
}

/** More than any picture has: a broken file can say any number. */
const MAX_FRAMES = 100_000;

const READERS: Partial<
  Record<PictureFormat, { type: string; delays(bytes: Uint8Array): readonly number[] }>
> = {
  gif: { type: "image/gif", delays: gifDelays },
  png: { type: "image/png", delays: pngDelays },
  webp: { type: "image/webp", delays: webpDelays },
  avif: { type: "image/avif", delays: avifDelays },
};

/**
 * How a picture moves, or undefined when it stands still. The file says how long each frame shows,
 * so nothing gets decoded for this.
 */
export function animationOf(
  bytes: Uint8Array,
  format: PictureFormat | undefined,
): Animation | undefined {
  const reader = format && READERS[format];
  if (!reader) return undefined;
  try {
    const delays = reader.delays(bytes);
    return delays.length > 1 ? { type: reader.type, delays: delays.map(shownFor) } : undefined;
  } catch {
    // It ends in the middle of something, so what it says cannot be trusted.
    return undefined;
  }
}

/** Seconds that all frames of a picture take, once. */
export const animationLength = ({ delays }: Pick<Animation, "delays">): number =>
  delays.reduce((sum, delay) => sum + delay, 0) / 1000;

/**
 * Which frame shows at a moment, in seconds from its start; before it the first, after it the last.
 * With `before` it is the last frame that starts before the moment, which is what shows when it plays
 * backwards: there a frame ends where it starts otherwise.
 */
export function animationFrameAt(
  { delays }: Pick<Animation, "delays">,
  seconds: number,
  before = false,
): number {
  // A moment a little off the start of a frame, as sums of floats are, is that start.
  const moment = Math.max(seconds, 0) * 1000 + (before ? -0.001 : 0.001);
  let end = 0;
  for (const [frame, delay] of delays.entries()) {
    end += delay;
    if (moment < end) return frame;
  }
  return delays.length - 1;
}
