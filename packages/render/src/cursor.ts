import type { RenderLayer } from "@animaquill/core";
import { TIME_TOLERANCE, isShownAt, mediaTimeOf, rangeOf } from "@animaquill/core/view";

/** Whether a layer is in the picture at a moment, also where a join has it show past its clip. */
export { isShownAt as showsAt };

/** Longer than any file takes to open, short enough to hold only the next clip or two. */
export const GET_READY_SECONDS = 1.5;

/**
 * A scene takes a page of its own, its fonts, its code and a first picture: a second or two, and up
 * to five on a computer without a graphics card. While playing, the next one gets that long.
 */
export const SCENE_READY_SECONDS = 6;

/** A jump this far ahead is cheaper by starting over at a keyframe than by decoding the way there. */
const MAX_WALK_SECONDS = 2;

/** Whether a layer comes into the picture soon, also early for a join. */
export function comesUpAfter(layer: RenderLayer, seconds: number): boolean {
  const { start } = rangeOf(layer);
  return start - TIME_TOLERANCE > seconds && start - seconds <= GET_READY_SECONDS;
}

/**
 * The scenes that run at a moment: those in the picture, those that come up soon and, while playing,
 * the next one already well before it does. Only that one: each takes memory and time from those
 * that show, and with a quick cut there would be many.
 */
export function scenesNear<Layer extends RenderLayer>(
  layers: readonly Layer[],
  seconds: number,
  playing: boolean,
): readonly Layer[] {
  const scenes = layers.filter(({ source }) => source.kind === "scene");
  const startOf = (layer: Layer) => rangeOf(layer).start;
  const next = playing
    ? Math.min(...scenes.map(startOf).filter((start) => start - TIME_TOLERANCE > seconds))
    : Infinity;
  const until = next - seconds <= SCENE_READY_SECONDS ? next : -Infinity;
  return scenes.filter(
    (layer) =>
      isShownAt(layer, seconds) || comesUpAfter(layer, seconds) || startOf(layer) === until,
  );
}

/**
 * Going forwards, this much of a file is worth a look for a keyframe on the way: a clip that plays
 * many times as fast skips past them, and starting over at one is cheaper than decoding all of it.
 */
const LOOK_AHEAD_SECONDS = 0.25;

/**
 * Where in its file a video is at a moment on the timeline: at its own speed, also past its clip for
 * a join, where it stays on its first frame before the file starts. After the last frame there is
 * nothing more to read, so the last one stays.
 */
export const fileTimeOf = (layer: RenderLayer, seconds: number): number =>
  Math.max(mediaTimeOf(layer, seconds), 0);

/** Where in its file a clip gets read when the playhead is at a moment, if at all. */
export function readingAt(layer: RenderLayer, seconds: number): number | undefined {
  if (isShownAt(layer, seconds)) return fileTimeOf(layer, seconds);
  return comesUpAfter(layer, seconds) ? fileTimeOf(layer, rangeOf(layer).start) : undefined;
}

export interface TimedFrame {
  readonly timestamp: number;
  close(): void;
}

export interface FrameSource<Frame extends TimedFrame> {
  /**
   * The frames from a moment on. Calling `return` during a `next` has to end that `next` early and
   * close every frame it does not hand out, because that is what gives up a decode under way.
   * Mediabunny does this, which an `async function*` would not.
   */
  samples(seconds: number): AsyncGenerator<Frame, void, unknown>;
  /** When the last keyframe at or before a moment is, which decoding can start at. */
  keyframeBefore?(seconds: number): Promise<number | undefined>;
}

/** What finds the frames of a clip in its file. */
export interface FrameReader<Frame extends TimedFrame> {
  /**
   * The frame that shows at a moment of the file. It stays open until the next question. Nothing
   * comes back for a question that was given up.
   */
  at(seconds: number): Promise<Frame | undefined>;
  /** Whether decoding had to start over for a frame since this was last asked. */
  takeCold(): boolean;
  /** Gives up what is being read when it does not lead to this moment. Says whether it did. */
  giveUpUnlessLeadsTo(seconds: number | undefined): boolean;
  /** Resolves once its frames and its decoder are given back. */
  close(): Promise<void>;
}

/**
 * Reads a video forwards, because a frame in the middle of a file costs decoding everything since
 * the last keyframe. Going on from the last frame is what makes playing possible.
 */
export class VideoCursor<Frame extends TimedFrame> implements FrameReader<Frame> {
  readonly #source: FrameSource<Frame>;
  #samples: AsyncGenerator<Frame, void, unknown> | undefined;
  #current: Frame | undefined;
  #next: Frame | undefined;
  /**
   * From where on what is being read is right, undefined while nothing is. A read starts with the
   * last frame at or before where it starts, and where there is none, as before the first frame of
   * a file that starts a little late, with the first frame after it: starting over for a moment in
   * between finds nothing else, so it does not. Once it went on, only its current frame counts.
   */
  #since: number | undefined;
  /** Whether decoding started over since it was last asked. */
  #cold = false;
  /** Getting ready and drawing can ask at once, and a generator takes one question at a time. */
  #queue: Promise<unknown> = Promise.resolve();
  /** Questions not answered yet, and where the last of them is going. */
  #reading = 0;
  #aim = 0;
  /** Goes up when all questions so far are given up. */
  #round = 0;
  #closed = false;

  constructor(source: FrameSource<Frame>) {
    this.#source = source;
  }

  async #pull(): Promise<Frame | undefined> {
    const result = await this.#samples?.next();
    return result?.done === false ? result.value : undefined;
  }

  takeCold(): boolean {
    const cold = this.#cold;
    this.#cold = false;
    return cold;
  }

  async #restart(seconds: number, round: number): Promise<void> {
    await this.#release();
    if (round !== this.#round) return;
    this.#cold = true;
    this.#samples = this.#source.samples(seconds);
    this.#current = await this.#pull();
    this.#next = await this.#pull();
    // Only a read that got this far is one to go on from: one that failed starts over.
    if (round === this.#round) this.#since = Math.min(seconds, this.#current?.timestamp ?? seconds);
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#queue.then(work);
    this.#queue = turn.catch(() => {});
    return turn;
  }

  /**
   * The frame showing at a moment. It stays open until the cursor moves on. Nothing comes back for a
   * question that was given up.
   */
  at(seconds: number): Promise<Frame | undefined> {
    if (this.#closed) return Promise.resolve(undefined);
    const round = this.#round;
    this.#aim = seconds;
    this.#reading += 1;
    return this.#inTurn(async () => {
      try {
        if (round !== this.#round) return undefined;
        const frame = await this.#moveTo(seconds, round);
        return round === this.#round ? frame : undefined;
      } finally {
        this.#reading -= 1;
        // The frames that came in are from a read that stopped halfway, and a closed frame gives its
        // memory back to the decoder. The next question starts clean.
        if (round !== this.#round) await this.#release();
      }
    });
  }

  /**
   * Gives up what is being read when it does not lead to this moment, which is when reaching the
   * moment takes starting over anyway. A read that does lead there goes on: it is the way there, and
   * starting over would throw away what it has done. Says whether it gave up.
   */
  giveUpUnlessLeadsTo(seconds: number | undefined): boolean {
    if (this.#reading === 0) return false;
    const leads =
      seconds !== undefined && seconds >= this.#aim && seconds - this.#aim <= MAX_WALK_SECONDS;
    if (leads) return false;
    this.#giveUp();
    return true;
  }

  /** What is being read stops too, because nobody is waiting for it any more. */
  close(): Promise<void> {
    this.#closed = true;
    this.#giveUp();
    return this.#inTurn(() => this.#release());
  }

  /** The read under way finds no more frames, ends, and cleans up in its own turn. */
  #giveUp(): void {
    this.#round += 1;
    const samples = this.#samples;
    this.#samples = undefined;
    void samples?.return();
  }

  async #moveTo(seconds: number, round: number): Promise<Frame | undefined> {
    // Asked for a moment before the first frame of a file again, as for every frame that is drawn
    // or gets ready while a clip at the start of its file comes up, a read must not start over:
    // each time is another decoder that decodes from a keyframe, for the same frame.
    const since = this.#since;
    const behind = since === undefined || seconds + TIME_TOLERANCE < since;
    if (behind || (await this.#startsOverFor(seconds))) await this.#restart(seconds, round);
    // A frame that starts at this moment is the one that shows, also with a float a little short.
    while (this.#next && this.#next.timestamp <= seconds + TIME_TOLERANCE) {
      this.#current?.close();
      this.#current = this.#next;
      this.#since = this.#current.timestamp;
      this.#next = await this.#pull();
    }
    return this.#current;
  }

  /** Whether what is read next is so far before a moment that starting over is the shorter way. */
  async #startsOverFor(seconds: number): Promise<boolean> {
    const next = this.#next?.timestamp;
    if (next === undefined || seconds - next <= LOOK_AHEAD_SECONDS) return false;
    if (seconds - next > MAX_WALK_SECONDS) return true;
    const keyframe = await this.#source.keyframeBefore?.(seconds);
    return keyframe !== undefined && keyframe > next + TIME_TOLERANCE;
  }

  async #release(): Promise<void> {
    this.#since = undefined;
    this.#current?.close();
    this.#next?.close();
    this.#current = undefined;
    this.#next = undefined;
    await this.#samples?.return();
    this.#samples = undefined;
  }
}
