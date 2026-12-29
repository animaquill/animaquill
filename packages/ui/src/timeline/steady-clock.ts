/** How long it takes to make up for what it is off. The longer, the more even, and the later. */
const SETTLES_MS = 1000;
/** Off by more than this, the sound stood still or leapt, as when its device only gets going. */
const FAR_MS = 30;

/**
 * The time of the picture while it plays, led by the clock of the sound. What that one says is right,
 * but it goes on in steps: a browser hands sound to the device in blocks of 3 to 40 ms, and its
 * clock moves with them. Asked at every refresh of the screen it is behind by another part of a step
 * each time, so that one frame shows for longer than the next and some never do. This one goes on
 * with the refreshes, which are even, and makes up for a small part of what it is off at each.
 */
export class SteadyClock {
  #time: number | undefined;
  #at = 0;

  /**
   * The time at a refresh of the screen, which `at` is, with what the clock of the sound says then.
   * The first is what the sound says, so whoever counts from there counts from the same moment.
   */
  read(sound: number, at: number): number {
    const before = this.#time;
    const passed = Math.max(at - this.#at, 0);
    this.#at = at;
    if (before === undefined) return (this.#time = sound);
    const next = before + passed;
    const off = sound - next;
    const led = Math.abs(off) > FAR_MS ? sound : next + off * Math.min(passed / SETTLES_MS, 1);
    // Time that went back would show frames again that people have seen.
    return (this.#time = Math.max(before, led));
  }
}
