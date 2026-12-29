/** Places that come by stay this far from where one frame gives way to the next, in frames. */
const KEEPS_OFF = 0.02;
/** How far that place moves away from halfway between the two, for that. */
const MOST_AWAY = 0.25;
/**
 * Where it is at first. A screen comes by at a few places between two frames, always the same ones:
 * at 0 and at a half with twice as many refreshes as frames. This is well away from those of all
 * rates there usually are.
 */
const TURN = 0.45;

/**
 * Which frame is nearest to a place between two, evenly: over and over at the same places, as with
 * a screen and frames whose rates fit, a frame gives way to the next at the same ones. Halfway
 * between two frames chance would say which one is nearer, and a frame would show for one refresh or
 * for three where it should for two. So where one gives way to the next is not halfway, but keeps
 * off the places that come by.
 */
export class EvenFrames {
  readonly #keepsOff: number;
  /** Where a frame gives way to the next, as a part of the way there. */
  #turn: number;
  #since = 0;

  constructor(turn = TURN, keepsOff = KEEPS_OFF) {
    this.#turn = turn;
    this.#keepsOff = keepsOff;
  }

  nearest(place: number): number {
    const whole = Math.floor(place);
    const part = place - whole;
    const isNext = part >= this.#turn;
    // Away from this place, on the side it is on already.
    const turn = isNext
      ? Math.min(this.#turn, part - this.#keepsOff)
      : Math.max(this.#turn, part + this.#keepsOff);
    this.#turn = Math.min(Math.max(turn, 0.5 - MOST_AWAY), 0.5 + MOST_AWAY);
    const frame = isNext ? whole + 1 : whole;
    this.#since = place - (frame - 1 + this.#turn);
    return frame;
  }

  /**
   * How far the last place was past the one where its frame begins, in frames. Whoever counts on
   * from there by itself gets to each next frame where this does.
   */
  get since(): number {
    return this.#since;
  }
}
