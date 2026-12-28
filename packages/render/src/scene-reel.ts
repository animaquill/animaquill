import type { FrameShare } from "./frame-budget.ts";
import type { HeldPicture } from "./scenes.ts";

/** What pictures of a scene for later take on top of what fits: so many are plenty at any size. */
const MOST_PICTURES = 60;

export interface SceneReelOptions {
  /** Time goes on while nothing is there to show, unlike in an export, which waits for each frame. */
  readonly isLive: boolean;
  /** What `late` was the last time. */
  readonly late: number;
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

/** Frames of the scene that are being made, the first one first. */
interface Stretch {
  readonly frames: ReadonlySet<number>;
  /** What was to come when it was started. */
  readonly coming: readonly number[];
}

/**
 * Shows a scene backwards whose code keeps count from frame to frame. Such a scene cannot go back:
 * it has to start over and run up to the frame. So it does that once for many frames: it runs up to
 * the first one of a stretch and goes on to the last, the pictures of all of them are kept, and
 * they show from the end. While one stretch shows, the one before it gets made.
 *
 * Time goes on meanwhile. Where starting over takes long, a stretch from where time is now would be
 * over before there is any picture of it, and so would the next one. So each leaves out as many
 * frames as went by while the last one was made.
 */
export class SceneReel {
  readonly #options: SceneReelOptions;
  #share: FrameShare | undefined;
  readonly #kept = new Map<number, HeldPicture>();
  /** What shows from now on, in the order it shows in: later frames of the scene first. */
  #coming: readonly number[] = [];
  /** What is being made, and nothing when nothing is. */
  #making: Stretch | undefined;
  #late: number;
  #closed = false;

  constructor(options: SceneReelOptions) {
    this.#options = options;
    this.#late = options.late;
  }

  /** How many frames ahead it is worth knowing about: a stretch, and what goes by before it. */
  static readonly ahead = MOST_PICTURES * 2;

  /** How many frames go by while a stretch is made. */
  get late(): number {
    return this.#late;
  }

  /** The frame that shows now, and those after it, each earlier in the scene than the last. */
  want(coming: readonly number[]): void {
    this.#coming = coming;
    const [now] = coming;
    if (now === undefined) return;
    const needed = new Set(coming);
    for (const [frame, picture] of this.#kept) if (!needed.has(frame)) this.#drop(frame, picture);
    const picture = this.#kept.get(now);
    if (picture) {
      this.#options.show(picture);
      if (!this.#making) this.#makeMore();
    } else if (!this.#isOnItsWay(now)) {
      if (this.#options.isLive) this.#makeMore();
      // An export waits for this very frame.
      else this.#make(coming.slice(0, this.#room));
    }
  }

  /** Whether what is being made has this frame, or what comes after it. */
  #isOnItsWay(now: number): boolean {
    const making = this.#making;
    if (!making) return false;
    if (making.frames.has(now)) return true;
    if (!this.#options.isLive) return false;
    // When all of it went by, how long it takes is only known to be longer than that.
    const isOver = [...making.frames].every((frame) => frame > now);
    if (isOver) this.#late = Math.max(this.#late, passed(making, now));
    return !isOver && [...making.frames].every((frame) => frame < now);
  }

  /** A picture came from the scene. */
  take(picture: HeldPicture): void {
    const { frame } = picture;
    if (this.#closed || !this.#coming.includes(frame) || this.#kept.has(frame)) {
      if (!this.#options.shows(picture)) picture.replace();
      return;
    }
    const bytes = bytesOf(picture);
    this.#share ??= this.#options.join(bytes, () => this.#fit());
    this.#share.expect(bytes);
    this.#share.keep(bytes);
    this.#kept.set(frame, picture.hold());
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

  /**
   * Makes the stretch before the ones there are, once half of the room is free: of what is not over
   * by the time it is made.
   */
  #makeMore(): void {
    const left = this.#coming.filter((frame) => !this.#kept.has(frame));
    const free = this.#room - this.#kept.size;
    if (left.length === 0 || free < Math.max(Math.floor(this.#room / 2), 1)) return;
    // The last frame stays when the clip is over, so that one is always worth it.
    const over = this.#options.isLive
      ? Math.min(Math.max(this.#late - this.#kept.size, 0), left.length - 1)
      : 0;
    this.#make(left.slice(over, over + free));
  }

  #make(frames: readonly number[]): void {
    const making = { frames: new Set(frames.toReversed()), coming: this.#coming };
    this.#making = making;
    void this.#run(making);
  }

  async #run(making: Stretch): Promise<void> {
    for (const frame of making.frames) {
      // This one and those after it went by while the others were made.
      if (frame > (this.#coming[0] ?? frame)) break;
      const reached = await this.#options.seek(frame);
      // Another stretch, or none: this one is not wanted any more.
      if (this.#making !== making) return;
      if (!reached) break;
    }
    this.#making = undefined;
    const [now] = this.#coming;
    if (now === undefined) return;
    this.#late = passed(making, now);
    if (making.frames.has(now) && !this.#kept.has(now)) this.#options.failed();
  }

  /** What shows last goes first when there is less room, and the one that shows now never goes. */
  #fit(): void {
    const share = this.#share;
    if (!share) return;
    const last = [...this.#kept.keys()].toSorted((a, b) => a - b);
    for (const frame of last) {
      if (!share.isOver) return;
      if (frame === this.#coming[0]) continue;
      this.#drop(frame, this.#kept.get(frame) as HeldPicture);
    }
  }

  #drop(frame: number, picture: HeldPicture): void {
    this.#kept.delete(frame);
    this.#share?.letGo(bytesOf(picture));
    if (!this.#options.shows(picture)) picture.replace();
    picture.release();
  }
}

const bytesOf = ({ image }: HeldPicture): number => image.width * image.height * 4;

/** How many frames went by since a stretch was started. */
function passed({ coming }: Stretch, now: number): number {
  const at = coming.findIndex((frame) => frame <= now);
  return at < 0 ? coming.length : at;
}
