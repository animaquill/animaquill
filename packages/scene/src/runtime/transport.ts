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
  /** The real time, in the same terms as a `TimeBase`. */
  wall(): number;
  /** Runs something on the next frame of the screen. */
  onScreenFrame(run: () => void): void;
  /** The walk itself failed, which is not the project's doing, and nobody would hear otherwise. */
  broke(error: unknown): void;
  /** Frames per second. */
  readonly fps: number;
  /** The same, exactly. */
  readonly rate?: FrameRate;
}

/** Next to a frame that takes longer than this, listening in between costs a playing scene nothing. */
const SLOW_FRAME_MS = 100;

/**
 * How many pictures can be on their way to whoever shows them. Without a graphics card the browser
 * takes longer to hand one over than a scene takes to draw the next. All that are on their way wait
 * for each other, and whatever people do on the page waits behind them: after 15 seconds of playing
 * two scenes the picture was 7 seconds behind the sound, and it took 40 seconds to stop. With three
 * it is a tenth of a second. With fewer, fewer of them get there, and with more each is later.
 */
const MOST_UNDERWAY = 3;

/** The frame a base says it is at a moment. */
export const frameAt = ({ frame, at, rate }: TimeBase, wall: number, fps: number) =>
  frame + Math.floor((((wall - at) * rate) / 1000) * fps);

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
  #base: TimeBase | undefined;
  #walking = false;
  #ticking = false;
  /**
   * What a frame shows changed after it read what it shows: it has to get there once more when it is
   * there, or it would show what was before.
   */
  #again = false;
  /** The frame has to be seen again as it is, see `retake`. */
  #retake = false;
  /** Pictures that did not get there yet, and what goes on when one does. */
  #underway = 0;
  #goOn: (() => void) | undefined;

  constructor(clock: Walkable, hooks: TransportHooks) {
    this.#clock = clock;
    this.#hooks = hooks;
  }

  seek(request: number, frame: number): void {
    this.#base = undefined;
    this.#request = request;
    this.#wanted = frame;
    void this.#walk();
  }

  play(base: TimeBase): void {
    this.#base = base.rate > 0 ? base : undefined;
    if (this.#base) this.#nextTick();
  }

  pause(): void {
    this.#base = undefined;
  }

  /**
   * What the frame shows changed while nothing moves, like a value people drag: the frame gets
   * there again, and is seen again. Whatever is under way gets there with the change anyway.
   */
  refresh(): void {
    if (this.#base || this.#clock.position < 0) return;
    if (this.#walking) {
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
    if (this.#clock.position < 0) return;
    this.#retake = true;
    void this.#walk();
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

  #tick = (): void => {
    this.#ticking = false;
    const base = this.#base;
    if (!base) return;
    this.#nextTick();
    // Somebody is waiting to hear about the frame they asked for, and time catches up after that.
    if (this.#request !== undefined) return;
    const { fps, rate = { num: fps, den: 1 } } = this.#hooks;
    const frame = positionAt(base, frameAt(base, this.#hooks.wall(), fps), rate);
    // Time that went back a little is a correction, and it passes by itself.
    if (frame > (this.#wanted ?? this.#clock.position)) {
      this.#wanted = frame;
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
          if (wanted > this.#clock.position) {
            this.#hooks.leaves();
            await this.#clock.step(wanted);
            this.#hooks.walked(this.#clock.position);
          } else if (wanted === this.#clock.position || this.#clock.rewind(wanted)) {
            const began = this.#hooks.wall();
            await this.#arrive(wanted);
            await this.#hearOut(this.#hooks.wall() - began);
          } else this.#cannotGoBack(wanted);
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
    if (this.#request !== undefined) this.#hooks.needsReplay(this.#request, frame);
    this.#request = undefined;
  }
}
