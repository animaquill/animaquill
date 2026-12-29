import { EvenFrames } from "@animaquill/core/even-frames";
import { type TimeBase, positionAt, type FrameRate } from "../protocol.ts";

/** The part of the clock that moving through time needs. */
export interface Walkable {
  /** Where it is, on a frame or between two of them. Less than zero before the first one. */
  readonly position: number;
  readonly stateful: boolean;
  step(target: number): Promise<void>;
  rewind(frame: number): boolean;
}

export interface TransportHooks {
  /** Time is about to move, and code of the project runs for that. */
  leaves(): void;
  /** Goes on once everything that was waiting to be heard by now has been. */
  turn(): Promise<void>;
  /** The first frame of a `seek` got there. Goes on until what is on it is ready to be seen. */
  arrived(): Promise<void>;
  /** Another picture of the frame as it is. No code of the project may run for it. */
  retake(): Promise<void>;
  seeked(request: number, frame: number, stateful: boolean): void;
  needsReplay(request: number, frame: number): void;
  /** Where a playing scene got to. */
  position(frame: number): void;
  /** A step of a walk is done. It may be a long walk, and somebody is keeping an eye on it. */
  walked(frame: number): void;
  /** It was told to leave: from here on nothing it does may send a picture, see `leave`. */
  left(nonce: number): void;
  /** The real time, in the same terms as a `TimeBase`. */
  wall(): number;
  /** Runs something on the next frame of the screen, and says when that is, as `wall` does. */
  onScreenFrame(run: (at: number) => void): void;
  /** The walk itself failed, which is not the project's doing, and nobody would hear otherwise. */
  broke(error: unknown): void;
  /** Frames per second. */
  readonly fps: number;
  /** The same, exactly. */
  readonly rate?: FrameRate;
}

/** Next to a frame that takes longer than this, listening in between costs a playing scene nothing. */
const SLOW_FRAME_MS = 100;

/** How long most screens show a frame. */
const SCREEN_FRAME_MS = 1000 / 60;

/**
 * How many pictures can be on their way to whoever shows them. Without a graphics card the browser
 * takes longer to hand one over than a scene takes to draw the next. All that are on their way wait
 * for each other, and whatever people do on the page waits behind them: after 15 seconds of playing
 * two scenes the picture was 7 seconds behind the sound, and it took 40 seconds to stop. With three
 * it is a tenth of a second. With fewer, fewer of them get there, and with more each is later.
 */
const MOST_UNDERWAY = 3;

/**
 * A base says when a frame begins, so a place between two belongs to the one before it, and the next
 * begins half a frame past what is nearest to it. That gives way only as far as the clocks of two
 * pages can be off: the base was made so that no refresh of the screen comes near it.
 */
const framesOfBase = () => new EvenFrames(0.5, 0.01);

/**
 * Moves a scene to where it was asked to be. Only one walk runs at a time, and it always heads for
 * the latest request, so a walk that a new request overtook does not have to finish first.
 */
export class Transport {
  readonly #clock: Walkable;
  readonly #hooks: TransportHooks;
  /** Where to go, and who to tell. A playing scene tells nobody. */
  #wanted: number | undefined;
  #request: number | undefined;
  /** How many frames past `#wanted` are as good, where it cannot go back. */
  #near = 0;
  #base: TimeBase | undefined;
  /** Which frame of the base it is at a refresh of the screen. */
  #frames = framesOfBase();
  #walking = false;
  #ticking = false;
  /**
   * What a frame shows changed after it read what it shows: it has to get there once more when it is
   * there, or it would show what was before.
   */
  #again = false;
  /** The frame has to be seen again as it is, see `retake`. */
  #retake = false;
  /**
   * It was asked for a frame it cannot go back to, and stands on one that nobody wants any more. A
   * page that starts over takes its place, and until then the frame is neither drawn nor seen again:
   * that would show it instead of the one people went to. Over once it gets to a frame after all.
   */
  #isPassed = false;
  /** Pictures that did not get there yet, and what goes on when one does. */
  #underway = 0;
  #goOn: (() => void) | undefined;
  /** It was told to leave, and moves nowhere any more. */
  #isOver = false;

  constructor(clock: Walkable, hooks: TransportHooks) {
    this.#clock = clock;
    this.#hooks = hooks;
  }

  seek(request: number, frame: number, near = 0): void {
    if (this.#isOver) return;
    this.#base = undefined;
    this.#request = request;
    this.#wanted = frame;
    this.#near = near;
    void this.#walk();
  }

  play(base: TimeBase): void {
    if (this.#isOver) return;
    // Correcting the time moves no frame that is not wrong by it.
    if (!this.#base) this.#frames = framesOfBase();
    this.#base = base.rate > 0 ? base : undefined;
    if (this.#base) this.#nextTick();
  }

  pause(): void {
    this.#base = undefined;
    // What `refresh` left to the next frame, which does not come now.
    if (this.#again) void this.#walk();
  }

  /**
   * What the frame shows changed, like a value people drag: the frame gets there again, and is seen
   * again. Whatever is under way gets there with the change anyway, and so does the next frame while
   * it plays, if there is one, see `#tick`.
   */
  refresh(): void {
    if (this.#isOver || this.#isPassed || this.#clock.position < 0) return;
    if (this.#walking || this.#base) {
      this.#again = true;
      return;
    }
    this.#wanted = this.#clock.position;
    void this.#walk();
  }

  /**
   * The frame is to be seen again just as it is, for a picture with other pixels. That waits until
   * nothing is under way: halfway to another frame it is no frame. A frame that gets there meanwhile
   * is seen with those pixels anyway.
   */
  retake(): void {
    if (this.#isOver || this.#isPassed || this.#clock.position < 0) return;
    this.#retake = true;
    void this.#walk();
  }

  /**
   * Nobody needs it any more. Says so right away, wherever it is: a walk can wait for code of the
   * project, for a font or for a picture to land that nobody tells it about any more, and whoever
   * waits for the answer only needs to know that no picture comes after it. The walk ends where it
   * can.
   */
  leave(nonce: number): void {
    this.#isOver = true;
    this.#base = undefined;
    this.#wanted = undefined;
    this.#request = undefined;
    this.#again = false;
    this.#retake = false;
    this.#hooks.left(nonce);
    this.#goOn?.();
  }

  /** A picture of the frame it is on set off for whoever shows it. */
  sent(): void {
    this.#underway += 1;
  }

  /** One got there. Code of a project can send some of its own, which nobody counted. */
  landed(): void {
    this.#underway = Math.max(this.#underway - 1, 0);
    this.#goOn?.();
  }

  /** Only one at a time, however often playing starts and stops within a frame of the screen. */
  #nextTick(): void {
    if (this.#ticking) return;
    this.#ticking = true;
    this.#hooks.onScreenFrame(this.#tick);
  }

  #tick = (at: number): void => {
    this.#ticking = false;
    const base = this.#base;
    if (!base) return;
    this.#nextTick();
    // Somebody is waiting to hear about the frame they asked for, and time catches up after that.
    if (this.#request !== undefined) return;
    const { fps, rate = { num: fps, den: 1 } } = this.#hooks;
    // The frame that belongs to this one of the screen, however long it took to get here: that is
    // another time each time, and the frames would not go on evenly. Unless it took so long that it
    // is the turn of the next already, on a page that has a lot to do.
    const wall = this.#hooks.wall();
    const passed = (wall - at > SCREEN_FRAME_MS ? wall : at) - base.at;
    const last = base.last ?? Number.POSITIVE_INFINITY;
    const now = base.frame + this.#frames.nearest(((passed * base.rate) / 1000) * fps - 0.5);
    const frame = positionAt(base, Math.min(now, last), rate);
    const { position } = this.#clock;
    // Time that went back a little is a correction, and it passes by itself.
    if (frame > (this.#wanted ?? position)) {
      this.#wanted = frame;
      void this.#walk();
    } else if (
      this.#again &&
      !this.#walking &&
      positionAt(base, Math.min(now + 1, last), rate) <= position
    ) {
      // The clip stands still on this frame: no other comes to show what changed.
      this.#wanted = position;
      void this.#walk();
    }
  };

  async #walk(): Promise<void> {
    if (this.#walking) return;
    this.#walking = true;
    try {
      for (;;) {
        while (this.#wanted !== undefined) {
          if (this.#isCrowded) {
            await this.#room();
            continue;
          }
          const wanted = this.#wanted;
          const { position } = this.#clock;
          if (wanted > position) {
            this.#isPassed = false;
            this.#hooks.leaves();
            await this.#clock.step(wanted);
            this.#hooks.walked(this.#clock.position);
          } else if (wanted === position || this.#clock.rewind(wanted)) {
            this.#isPassed = false;
            const began = this.#hooks.wall();
            await this.#arrive(wanted);
            await this.#hearOut(this.#hooks.wall() - began);
          } else if (position <= wanted + this.#near) this.#wanted = position;
          else this.#cannotGoBack(wanted);
        }
        // Playing gets to the next frame anyway, with whatever changed.
        if (this.#again && !this.#base) {
          this.#again = false;
          this.#wanted = this.#clock.position;
        } else if (this.#retake) {
          if (this.#isCrowded) {
            await this.#room();
            continue;
          }
          this.#retake = false;
          const began = this.#hooks.wall();
          await this.#hooks.retake();
          await this.#hearOut(this.#hooks.wall() - began);
        } else break;
      }
    } catch (error) {
      this.#wanted = undefined;
      this.#again = false;
      this.#retake = false;
      this.#hooks.broke(error);
    } finally {
      this.#walking = false;
    }
  }

  get #isCrowded(): boolean {
    return this.#underway >= MOST_UNDERWAY;
  }

  /**
   * Goes on once a picture got there. What to draw is only decided then: by that time it is another
   * frame that is wanted, and those in between were never drawn for nobody to see.
   */
  #room(): Promise<void> {
    return new Promise((resolve) => (this.#goOn = resolve));
  }

  /**
   * A frame can take long to draw, and what was said meanwhile waits: all moves of a drag, and
   * whether this scene is still there. All of that is heard before the next one, which is drawn once
   * for the last of it. With a frame for each it would fall further and further behind, and look like
   * a scene that hangs. While it plays, a frame that was quick to draw goes without: the wait would
   * cost the next one its place on the screen.
   */
  async #hearOut(took: number): Promise<void> {
    if (!this.#base || took > SLOW_FRAME_MS) await this.#hooks.turn();
  }

  async #arrive(frame: number): Promise<void> {
    this.#again = false;
    this.#retake = false;
    await this.#hooks.arrived();
    if (this.#isOver) return;
    // Somebody may have asked for something else in the meantime. A playing scene often gets here
    // with the next frame already wanted, and it did get here.
    if (this.#wanted !== frame) {
      if (this.#request === undefined) this.#hooks.position(frame);
      return;
    }
    this.#wanted = undefined;
    if (this.#request === undefined) {
      this.#hooks.position(frame);
    } else {
      this.#hooks.seeked(this.#request, frame, this.#clock.stateful);
      this.#request = undefined;
    }
  }

  #cannotGoBack(frame: number): void {
    this.#wanted = undefined;
    // Nobody makes a new page for a walk that only follows the time.
    if (this.#request === undefined) return;
    this.#isPassed = true;
    this.#again = false;
    this.#retake = false;
    this.#hooks.needsReplay(this.#request, frame);
    this.#request = undefined;
  }
}
