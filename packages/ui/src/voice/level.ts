/** How loud the microphone is, as people see it. Nothing here touches the page. */

/** The quietest the meter shows, in decibels. */
export const QUIETEST = -60;
/** Speech should peak in here: loud enough over the noise, and with room before it breaks up. */
export const GOOD_FROM = -24;
export const GOOD_TO = -6;
/** From here on it broke up, or is about to. */
const CLIPPING = -0.3;
/** Louder than this somebody speaks, and quieter than `GOOD_FROM` it is too quiet. */
const SPEECH_FROM = -50;
/** How long a peak counts: long enough to go through the pauses between words. */
const REMEMBER_SECONDS = 3;
/** How long the meter keeps showing where the last peak was. */
const HOLD_SECONDS = 1.2;
/** How fast the bar falls, in decibels per second, as meters do. */
const FALL = 40;

export const decibelsOf = (level: number): number =>
  level > 0 ? Math.max(20 * Math.log10(level), QUIETEST) : QUIETEST;

/** How far along the meter a level is, from 0 to 1. */
export const alongMeter = (decibels: number): number =>
  Math.min(Math.max((decibels - QUIETEST) / -QUIETEST, 0), 1);

/** Not a single sound for this long comes only from a microphone that is off. */
const DEAD_SECONDS = 2;

/** `good` covers nobody speaking as well, and `none` is a microphone that gives nothing at all. */
export type LevelWord = "good" | "quiet" | "loud" | "none";

export interface LevelReading {
  /** In decibels of full scale. */
  readonly now: number;
  readonly peak: number;
  readonly word: LevelWord;
}

export const SILENT_READING: LevelReading = { now: QUIETEST, peak: QUIETEST, word: "good" };

/** What the meter says, out of the loudest sample of each block that comes. */
export class LevelWatch {
  #time = 0;
  #soundAt = 0;
  #now = QUIETEST;
  #held = { at: 0, decibels: QUIETEST };
  #recent: { readonly at: number; readonly decibels: number }[] = [];

  /** `seconds` is how long the block is. */
  note(level: number, seconds: number): LevelReading {
    this.#time += seconds;
    if (level > 0) this.#soundAt = this.#time;
    const decibels = decibelsOf(level);
    this.#now = Math.max(decibels, this.#now - FALL * seconds);
    if (decibels >= this.#held.decibels || this.#time - this.#held.at > HOLD_SECONDS)
      this.#held = { at: this.#time, decibels };
    this.#recent = this.#recent.filter(({ at }) => this.#time - at < REMEMBER_SECONDS);
    // Only what could be the loudest later on: a few numbers, however short the blocks are.
    this.#recent = this.#recent.filter((each) => each.decibels > decibels);
    this.#recent.push({ at: this.#time, decibels });
    const loudest = (this.#recent[0] as { decibels: number }).decibels;
    const word =
      this.#time - this.#soundAt >= DEAD_SECONDS
        ? "none"
        : loudest >= CLIPPING
          ? "loud"
          : loudest >= SPEECH_FROM && loudest < GOOD_FROM
            ? "quiet"
            : "good";
    return { now: this.#now, peak: this.#held.decibels, word };
  }
}
