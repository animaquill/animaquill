/** What decoded frames that wait to be shown may take in the preview, for all clips together. */
export const PREVIEW_FRAMES_BYTES = 256 * 1024 * 1024;
/** And in an export, where they keep the format of the decoder and all of their pixels. */
export const EXPORT_FRAMES_BYTES = 512 * 1024 * 1024;

/**
 * How much memory frames that are kept to be shown later take, for everything that keeps some. The
 * limit is a hard one: whoever joins makes the others let go of what is over their part before it
 * gets its own. Only a single frame each always fits, however large it is, because without one
 * there is no picture.
 */
export class FrameBudget {
  readonly limit: number;
  readonly #shares = new Set<FrameShare>();

  constructor(limit: number) {
    this.limit = limit;
  }

  /** The bytes of all frames that are kept now. */
  get held(): number {
    let bytes = 0;
    for (const share of this.#shares) bytes += share.heldBytes;
    return bytes;
  }

  /** How many share it. */
  get size(): number {
    return this.#shares.size;
  }

  /**
   * An equal part of it, for frames of this many bytes. `changed` gets called whenever the part
   * got larger or smaller, and has to let go of the frames that are too many before it returns, see
   * `isOver`.
   */
  join(bytes: number, changed: () => void): FrameShare {
    const share = new FrameShare(this, bytes, changed, () => {
      this.#shares.delete(share);
      this.#tell(share);
    });
    this.#shares.add(share);
    this.#tell(share);
    return share;
  }

  #tell(except: FrameShare): void {
    for (const share of this.#shares) if (share !== except) share.changed();
  }
}

/** The part of a budget that one reader has. Its frames can be of different sizes. */
export class FrameShare {
  readonly #budget: FrameBudget;
  readonly #left: () => void;
  readonly changed: () => void;
  #bytes: number;
  #held = 0;
  #heldBytes = 0;

  constructor(budget: FrameBudget, bytes: number, changed: () => void, left: () => void) {
    this.#budget = budget;
    this.#bytes = Math.max(bytes, 1);
    this.changed = changed;
    this.#left = left;
  }

  /** What the next frame is taken to need. */
  get bytes(): number {
    return this.#bytes;
  }

  /** How many frames like the next one there is room for in all, at least one. */
  get room(): number {
    return Math.max(Math.floor(this.#part / this.#bytes), 1);
  }

  /** How many frames are kept. */
  get held(): number {
    return this.#held;
  }

  /** What those take. */
  get heldBytes(): number {
    return this.#heldBytes;
  }

  /** There is no room for the next one until another one goes. */
  get isFull(): boolean {
    return this.#held > 0 && this.#heldBytes + this.#bytes > this.#part;
  }

  /** Some of the frames have to go. */
  get isOver(): boolean {
    return this.#held > 1 && this.#heldBytes > this.#part;
  }

  get #part(): number {
    return this.#budget.limit / Math.max(this.#budget.size, 1);
  }

  /** The frames from now on take so much, as far as that is known before there is one. */
  expect(bytes: number): void {
    this.#bytes = Math.max(bytes, 1);
  }

  /** One more is kept, which takes so much. */
  keep(bytes: number): void {
    this.#held += 1;
    this.#heldBytes += bytes;
  }

  /** One that takes so much goes. */
  letGo(bytes: number): void {
    this.#held -= 1;
    this.#heldBytes -= bytes;
  }

  /** Its part goes to the others. */
  leave(): void {
    this.#left();
  }
}
