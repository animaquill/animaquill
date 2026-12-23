import type { RenderLayer } from "@animaquill/core";
import { takesBefore } from "@animaquill/core/time-map";
import { TIME_TOLERANCE } from "@animaquill/core/view";
import { VideoCursor, type FrameReader, type FrameSource, type TimedFrame } from "./cursor.ts";
import type { ReverseSource } from "./reverse-reader.ts";

/** A video that can be read both ways. */
export interface TwoWaySource<Frame extends TimedFrame> extends FrameSource<Frame> {
  /** For what plays backwards: made when it is first asked for. */
  readonly backwards: () => Pick<ReverseSource<never>, "rounding">;
}

/** Whether a layer shows the frame before each moment of its media, and not the one at it. */
export const isTurned = ({ time }: RenderLayer): boolean => time !== undefined && takesBefore(time);

/** Whether a layer shows one moment of its media all along. */
export const standsStill = ({ time }: RenderLayer): boolean =>
  time !== undefined && time.speed === 0 && time.knots === undefined;

/** So many steps in a row to later moments are the timeline playing backwards. */
const STEPS_TO_TURN = 3;
/** One further than this is a jump. */
const STEP_SECONDS = 1;

/**
 * Reads a clip that plays backwards. Its media goes back while the timeline goes on, which is for
 * `ReverseReader`; when people play the timeline backwards too, the media goes on, and a cursor
 * reads it. Only one of the two is there at a time, because a decoder is a scarce thing. What
 * stands still needs one frame only, which is for the cursor too.
 */
export class TurnedReader<Frame extends TimedFrame> implements FrameReader<Frame> {
  readonly #source: TwoWaySource<Frame>;
  readonly #openBack: () => FrameReader<Frame>;
  readonly #still: boolean;
  #reader: FrameReader<Frame> | undefined;
  #forwards = false;
  #last: number | undefined;
  #steps = 0;
  /** The reader before this one, until it gave its decoder back. */
  #closing: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(source: TwoWaySource<Frame>, openBack: () => FrameReader<Frame>, still: boolean) {
    this.#source = source;
    this.#openBack = openBack;
    this.#still = still;
  }

  async at(seconds: number): Promise<Frame | undefined> {
    const reader = this.#readerFor(seconds);
    const forwards = this.#forwards;
    await this.#closing;
    if (this.#closed) return undefined;
    if (!forwards) return reader.at(seconds);
    // The frame that `ReverseReader` would find: the last one that starts before the moment.
    const rounding = await this.#source.backwards().rounding();
    return reader.at(Math.max(seconds - rounding - 2 * TIME_TOLERANCE, 0));
  }

  takeCold(): boolean {
    return this.#reader?.takeCold() ?? false;
  }

  giveUpUnlessLeadsTo(seconds: number | undefined): boolean {
    return this.#reader?.giveUpUnlessLeadsTo(seconds) ?? false;
  }

  async close(): Promise<void> {
    this.#closed = true;
    await Promise.all([this.#closing, this.#reader?.close()]);
  }

  #readerFor(seconds: number): FrameReader<Frame> {
    const by = this.#last === undefined ? 0 : seconds - this.#last;
    this.#last = seconds;
    if (by > TIME_TOLERANCE && by < STEP_SECONDS) this.#steps += 1;
    else if (Math.abs(by) > TIME_TOLERANCE) this.#steps = 0;
    const forwards = this.#still || this.#steps >= STEPS_TO_TURN;
    if (this.#reader && forwards === this.#forwards) return this.#reader;
    const old = this.#reader;
    const before = this.#closing;
    if (old) this.#closing = Promise.all([before, old.close().catch(() => {})]).then(() => {});
    this.#forwards = forwards;
    this.#reader = forwards ? new VideoCursor(this.#source) : this.#openBack();
    return this.#reader;
  }
}
