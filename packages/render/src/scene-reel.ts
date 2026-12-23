import type { FrameShare } from "./frame-budget.ts";
import type { HeldPicture } from "./scenes.ts";

/** What pictures of a scene for later take on top of what fits: so many are plenty at any size. */
const MOST_PICTURES = 60;

export interface SceneReelOptions {
  /** Sends the scene to a frame. Gives whether it got there. */
  seek(frame: number): Promise<boolean>;
  /** The picture of the frame that was asked for is here. */
  show(picture: HeldPicture): void;
  /** Whether a picture is the one that shows, which somebody else lets go of. */
  shows(picture: HeldPicture): boolean;
  /** The scene did not get to the frame that is asked for. */
  failed(): void;
  /** Its part of the memory that frames may take. `changed` is for when that got smaller. */
  join(bytes: number, changed: () => void): FrameShare;
}

/**
 * Shows a scene backwards whose code keeps count from frame to frame. Such a scene cannot go back:
 * it has to start over and run up to the frame. So it does that once for many frames: it runs up to
 * the first one of a stretch and goes on to the last, the pictures of all of them are kept, and
 * they show from the end. While one stretch shows, the one before it gets made.
 */
export class SceneReel {
  readonly #options: SceneReelOptions;
  #share: FrameShare | undefined;
  readonly #kept = new Map<number, HeldPicture>();
  /** What shows from now on, in the order it shows in: later frames of the scene first. */
  #coming: readonly number[] = [];
  /** The frames being made, and nothing when none are. */
  #making: ReadonlySet<number> | undefined;
  #closed = false;

  constructor(options: SceneReelOptions) {
    this.#options = options;
  }

  /** How many frames ahead it is worth knowing about. */
  static readonly ahead = MOST_PICTURES;

  /** The frame that shows now, and those after it, each earlier in the scene than the last. */
  want(coming: readonly number[]): void {
    this.#coming = coming;
    const [now] = coming;
    if (now === undefined) return;
    const needed = new Set(coming);
    for (const [frame, picture] of this.#kept) if (!needed.has(frame)) this.#drop(frame, picture);
    const picture = this.#kept.get(now);
    if (picture) this.#options.show(picture);
    if (!picture && !this.#making?.has(now)) this.#make(coming.slice(0, this.#room));
    else if (!this.#making) this.#makeMore();
  }

  /** A picture came from the scene. */
  take(picture: HeldPicture): void {
    const { frame } = picture;
    if (this.#closed || !this.#coming.includes(frame) || this.#kept.has(frame)) {
      if (!this.#options.shows(picture)) picture.replace();
      return;
    }
    const bytes = Math.max(picture.image.width * picture.image.height * 4, 1);
    this.#share ??= this.#options.join(bytes, () => this.#fit());
    this.#share.keep();
    this.#kept.set(frame, picture.hold());
    this.#share.growTo(bytes);
    if (frame === this.#coming[0]) this.#options.show(picture);
    this.#fit();
  }

  /** Lets go of everything. What shows stays with whoever shows it. */
  close(): void {
    this.#closed = true;
    this.#making = undefined;
    for (const [frame, picture] of this.#kept) this.#drop(frame, picture);
    this.#share?.leave();
  }

  get #room(): number {
    return Math.min(this.#share?.room ?? MOST_PICTURES / 2, MOST_PICTURES);
  }

  /** Makes the stretch before the ones there are, once half of the room is free. */
  #makeMore(): void {
    const left = this.#coming.filter((frame) => !this.#kept.has(frame));
    const free = this.#room - this.#kept.size;
    if (left.length === 0 || free < Math.max(Math.floor(this.#room / 2), 1)) return;
    this.#make(left.slice(0, free));
  }

  #make(frames: readonly number[]): void {
    const making = new Set(frames.toReversed());
    this.#making = making;
    void this.#run(making);
  }

  async #run(making: ReadonlySet<number>): Promise<void> {
    for (const frame of making) {
      const reached = await this.#options.seek(frame);
      // Another stretch, or none: this one is not wanted any more.
      if (this.#making !== making) return;
      if (!reached) break;
    }
    this.#making = undefined;
    const [now] = this.#coming;
    if (now !== undefined && making.has(now) && !this.#kept.has(now)) this.#options.failed();
  }

  /** What shows last goes first when there is less room, and the one that shows now never goes. */
  #fit(): void {
    const share = this.#share;
    if (!share) return;
    const last = [...this.#kept.keys()].toSorted((a, b) => a - b);
    for (const frame of last) {
      if (share.held <= Math.max(share.room, 1)) return;
      if (frame === this.#coming[0]) continue;
      this.#drop(frame, this.#kept.get(frame) as HeldPicture);
    }
  }

  #drop(frame: number, picture: HeldPicture): void {
    this.#kept.delete(frame);
    this.#share?.letGo();
    if (!this.#options.shows(picture)) picture.replace();
    picture.release();
  }
}
