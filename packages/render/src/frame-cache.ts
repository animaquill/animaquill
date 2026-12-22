/** A frame that somebody draws, until they say that they are done. */
export interface HeldFrame<Frame> {
  readonly frame: Frame;
  release(): void;
}

interface Entry<Frame> {
  readonly frame: Promise<Frame>;
  /** Known once it is there. */
  bytes: number;
  users: number;
}

export interface FrameCacheParts<Frame> {
  make(index: number): Promise<Frame>;
  bytesOf(frame: Frame): number;
  close(frame: Frame): void;
}

/**
 * The frames of a picture that moves, by their number: what was drawn last stays, as far as there is
 * room, so that a short one that goes round and round is only decoded once. A frame that somebody
 * draws is never closed under them.
 */
export class FrameCache<Frame> {
  readonly #parts: FrameCacheParts<Frame>;
  readonly #room: number;
  /** The ones used last come last. */
  readonly #entries = new Map<number, Entry<Frame>>();
  #closed = false;

  constructor(parts: FrameCacheParts<Frame>, room: number) {
    this.#parts = parts;
    this.#room = room;
  }

  async hold(index: number): Promise<HeldFrame<Frame>> {
    const entry = this.#entries.get(index) ?? this.#make(index);
    this.#entries.delete(index);
    this.#entries.set(index, entry);
    entry.users += 1;
    let held = true;
    const release = () => {
      if (!held) return;
      held = false;
      entry.users -= 1;
      this.#makeRoom();
    };
    try {
      return { frame: await entry.frame, release };
    } catch (error) {
      // It may work the next time.
      if (this.#entries.get(index) === entry) this.#entries.delete(index);
      throw error;
    }
  }

  /** Nobody asks for frames any more. Those that are being drawn go once that is done. */
  close(): void {
    this.#closed = true;
    this.#makeRoom();
  }

  #make(index: number): Entry<Frame> {
    const entry: Entry<Frame> = { frame: this.#parts.make(index), bytes: 0, users: 0 };
    void entry.frame.then(
      (frame) => {
        entry.bytes = this.#parts.bytesOf(frame);
        this.#makeRoom();
      },
      () => {},
    );
    return entry;
  }

  #makeRoom(): void {
    let bytes = 0;
    for (const entry of this.#entries.values()) bytes += entry.bytes;
    for (const [index, entry] of this.#entries) {
      if (!this.#closed && bytes <= this.#room) return;
      if (entry.users > 0) continue;
      this.#entries.delete(index);
      bytes -= entry.bytes;
      void entry.frame.then(this.#parts.close, () => {});
    }
  }
}
