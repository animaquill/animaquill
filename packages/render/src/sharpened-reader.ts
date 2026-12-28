import { TIME_TOLERANCE } from "@animaquill/core/view";
import type { FrameReader, TimedFrame } from "./cursor.ts";
import type { ReverseSource } from "./reverse-reader.ts";

/** What a frame that was copied too small gets read again with, larger. */
export interface Sharpening<Sample extends TimedFrame, Frame extends TimedFrame> {
  /**
   * Whether it is in the picture now. One that only gets ready has nobody to look at it, and a larger
   * frame would take a decoder from those that show.
   */
  isSeen(): boolean;
  /** How large it has to be now, by a name, or nothing where the one it has is as large as it shows. */
  wanted(frame: Frame): string | undefined;
  readonly source: Pick<ReverseSource<Sample>, "samples">;
  copy(sample: Sample): Frame | Promise<Frame>;
  /** A sharp one is there now for the frame that was handed out last. */
  ready(): void;
}

interface Sharp<Frame> {
  readonly size: string;
  readonly frame: Frame;
}

const isSameTime = (a: number | undefined, b: number): boolean =>
  a !== undefined && Math.abs(a - b) < TIME_TOLERANCE;

/**
 * Hands out the frames of a reader, and a larger copy of the one that it stays on: that one alone is
 * decoded once more, while the small one shows. It takes a decoder of its own only as long as that
 * goes on, and the next frame ends it.
 */
export class SharpenedReader<
  Sample extends TimedFrame,
  Frame extends TimedFrame,
> implements FrameReader<Frame> {
  readonly #reader: FrameReader<Frame>;
  readonly #parts: Sharpening<Sample, Frame>;
  #sharp: Sharp<Frame> | undefined;
  /** What the next question gets. The one before may be on its way to the picture until then. */
  #next: Sharp<Frame> | undefined;
  #reading: { readonly size: string; readonly timestamp: number; end: () => void } | undefined;
  /** What could not be read. Trying again for every frame would not make it better. */
  #failed: number | undefined;
  readonly #ending = new Set<Promise<void>>();
  #closed = false;

  constructor(reader: FrameReader<Frame>, parts: Sharpening<Sample, Frame>) {
    this.#reader = reader;
    this.#parts = parts;
  }

  async at(seconds: number): Promise<Frame | undefined> {
    const frame = await this.#reader.at(seconds);
    if (!frame || this.#closed) return frame;
    const { timestamp } = frame;
    const isSeen = this.#parts.isSeen();
    const size = isSeen ? this.#parts.wanted(frame) : undefined;
    if (this.#next) {
      this.#sharp?.frame.close();
      this.#sharp = this.#next;
      this.#next = undefined;
    }
    // Out of the picture it stays for coming back to the same frame, as with one step out and in.
    const isLargeEnough = isSeen && size === undefined;
    if (isLargeEnough || !isSameTime(this.#sharp?.frame.timestamp, timestamp)) this.#letGo();
    if (this.#reading?.timestamp !== timestamp || this.#reading.size !== size) this.#stop();
    if (this.#failed !== timestamp) this.#failed = undefined;
    if (
      size !== undefined &&
      this.#sharp?.size !== size &&
      !this.#reading &&
      this.#failed === undefined
    ) {
      this.#read(timestamp, size);
    }
    // One of another size is still better than the small one, until the right one is there.
    return this.#sharp?.frame ?? frame;
  }

  takeCold(): boolean {
    return this.#reader.takeCold();
  }

  giveUpUnlessLeadsTo(seconds: number | undefined): boolean {
    return this.#reader.giveUpUnlessLeadsTo(seconds);
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#stop();
    await this.#reader.close();
    this.#letGo();
    await Promise.all(this.#ending);
  }

  #letGo(): void {
    this.#sharp?.frame.close();
    this.#sharp = undefined;
    this.#next?.frame.close();
    this.#next = undefined;
  }

  #stop(): void {
    this.#reading?.end();
    this.#reading = undefined;
  }

  #read(timestamp: number, size: string): void {
    const samples = this.#parts.source.samples([timestamp]);
    const reading = { size, timestamp, end: () => void samples.return().catch(() => {}) };
    this.#reading = reading;
    const isOver = () => this.#reading !== reading;
    // It can be taken before the decoder is given back, so that `#next` does not tell.
    let isRead = false;
    const run = async () => {
      try {
        const { value: sample } = await samples.next();
        if (!sample) return;
        let frame: Frame;
        try {
          if (isOver()) return;
          frame = await this.#parts.copy(sample);
        } finally {
          sample.close();
        }
        // The frame before stands for one that does not come out of the decoder.
        if (isOver() || !isSameTime(frame.timestamp, timestamp)) {
          frame.close();
          return;
        }
        this.#next = { size, frame };
        isRead = true;
      } finally {
        await samples.return();
      }
    };
    const ending: Promise<void> = run()
      .catch(() => {})
      .finally(() => {
        this.#ending.delete(ending);
        if (isOver()) return;
        this.#reading = undefined;
        if (this.#next) this.#parts.ready();
        else if (!isRead) this.#failed = timestamp;
      });
    this.#ending.add(ending);
  }
}
