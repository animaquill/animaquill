/** What time it is on the clock of this page, in milliseconds since 1970. */
export const pageTime = (): number => performance.timeOrigin + performance.now();

/**
 * How another page has a moment of this one. A page looks at the time of day once, as it begins, and
 * goes on from there with a clock that stands still while the computer sleeps, on macOS and Linux.
 * So an editor that was open during the night is hours behind a scene that it opens in the morning.
 * The time of day gets put right now and then as well: pages that began an hour apart can be some
 * milliseconds apart, or a tenth of a second.
 *
 * Whenever the other page answers, it says what its clock shows. That was at some moment between the
 * question and the answer, which leaves little room, and less with every answer.
 */
export class PageClock {
  /** Before this the page said nothing. */
  readonly #began: number;
  /** When it was asked what it has not answered yet, by the number of the question. */
  readonly #asked = new Map<number, number>();
  /** Its clock is ahead by no less than this, and by no more than that. */
  #least = Number.NEGATIVE_INFINITY;
  #most = Number.POSITIVE_INFINITY;

  constructor(began = pageTime()) {
    this.#began = began;
  }

  /** A question goes out to it now. */
  asked(nonce: number): void {
    this.#asked.set(nonce, pageTime());
  }

  /** What its clock showed as it answered a question, or as it said something by itself. */
  showed(clock: number | undefined, nonce?: number): void {
    const now = pageTime();
    const since = nonce === undefined ? this.#began : this.#asked.get(nonce);
    if (since === undefined) return;
    if (nonce !== undefined) {
      // It hears them in turn, so it answers none from before this one any more.
      for (const [other, at] of this.#asked) if (at <= since) this.#asked.delete(other);
    }
    if (clock === undefined) return;
    this.#least = Math.max(this.#least, clock - now);
    this.#most = Math.min(this.#most, clock - since);
  }

  /**
   * What a moment of this page is on its clock. They agree for as long as nothing speaks against it.
   * When they do not, what it says gets here sooner than what it is asked gets there: it may have a
   * lot to do, and a page takes long to load before it says its first word.
   */
  there(at: number): number {
    return this.#least > 0 || this.#most < 0 ? at + this.#least : at;
  }
}
