export interface OriginPoolOptions {
  /** What a pool before this one retired. A compositor can go, and the page goes on. */
  readonly retired?: readonly string[];
  /**
   * Somebody else has scenes there: of those that are used as little and not in doubt, it goes last.
   */
  readonly last?: string | undefined;
  /** One more is out, which whoever makes the next pool has to know. */
  readonly onRetire?: (origin: string) => void;
}

/**
 * Which origin a new scene gets. Chrome puts sandboxed pages into processes by origin, so two scenes
 * on one origin hang together, and a new scene next to a hung one never starts. This hands out a
 * fixed set of origins so that scenes stay apart, and only shares when there are more scenes than
 * origins.
 *
 * A process that hangs can outlive its frame, in Edge by minutes at least, and everything that starts
 * on its origin then waits for it. So an origin where a scene hung stays out for as long as the page
 * lives. When none are left, only a new page helps.
 *
 * A scene that goes while it says nothing may have hung as well, but most of those are just slow:
 * without a graphics card every scene that goes is in the middle of a frame. Its origin is in doubt,
 * which only means that another one goes first, until something runs there again.
 */
export class OriginPool {
  readonly #uses: Map<string, number>;
  readonly #retired: Set<string>;
  /** Where a scene said nothing any more as it went, and nothing has run since. */
  readonly #doubted = new Set<string>();
  /** Those of the retired ones where nothing that waits to start is going to. */
  readonly #hung = new Set<string>();
  /** Where several ran as it retired. */
  readonly #crowded = new Set<string>();
  readonly #last: string | undefined;
  readonly #onRetire: ((origin: string) => void) | undefined;
  #next = 0;

  /** `compositor` is where the scenes are shown, which must never be where they run. */
  constructor(
    origins: readonly string[],
    compositor: string,
    { retired = [], last, onRetire }: OriginPoolOptions = {},
  ) {
    if (origins.length === 0) throw new Error("A scene needs an origin to run on");
    if (origins.includes(compositor)) {
      throw new Error("Scenes on the compositor's origin would hang it with them");
    }
    this.#uses = new Map(origins.map((origin) => [origin, 0]));
    this.#retired = new Set(retired);
    this.#last = last;
    this.#onRetire = onRetire;
  }

  /**
   * The least used origin, going round, or nothing when none are left. `except` is one that a new
   * scene must not share, as long as there is another one. Of those that are used as little, the
   * one that goes last does, and the ones in doubt after that.
   */
  take(except?: string): string | undefined {
    const origins = [...this.#uses.keys()];
    const usable = origins.filter((origin) => !this.#retired.has(origin));
    if (usable.length === 0) return undefined;
    const candidates = usable.filter((origin) => origin !== except);
    const from = candidates.length > 0 ? candidates : usable;
    const fewest = Math.min(...from.map((origin) => this.#uses.get(origin) ?? 0));
    const free = from.filter((origin) => this.#uses.get(origin) === fewest);
    const sure = free.filter((origin) => !this.#doubted.has(origin));
    const own = sure.filter((origin) => origin !== this.#last);
    const best = [own, sure].find((some) => some.length > 0) ?? free;
    for (let step = 0; step < origins.length; step += 1) {
      const origin = origins[(this.#next + step) % origins.length] as string;
      if (best.includes(origin)) {
        this.#next = (this.#next + step + 1) % origins.length;
        this.#uses.set(origin, fewest + 1);
        return origin;
      }
    }
    throw new Error("Unreachable: there is always a least used origin");
  }

  give(origin: string): void {
    const uses = this.#uses.get(origin);
    if (uses) this.#uses.set(origin, uses - 1);
  }

  /** A scene went from here without a word, so what comes next goes somewhere else if it can. */
  doubt(origin: string): void {
    this.#doubted.add(origin);
  }

  /** Something runs here and says so. */
  trust(origin: string): void {
    this.#doubted.delete(origin);
  }

  /** Whether something hangs here, which whatever is about to start here would wait for. */
  isHung(origin: string): boolean {
    return this.#hung.has(origin);
  }

  /**
   * Nothing starts here again. Giving it back later changes nothing about that. What is here already
   * may go on, unless it is one that hangs.
   */
  retire(origin: string, isHung = false): void {
    if (isHung) this.#hung.add(origin);
    if (this.#retired.has(origin)) return;
    this.#retired.add(origin);
    if ((this.#uses.get(origin) ?? 0) > 1) this.#crowded.add(origin);
    this.#onRetire?.(origin);
  }

  /** Whether several ran on it as it retired: any of them can be the one that hung, and took the others along. */
  wasCrowded(origin: string): boolean {
    return this.#crowded.has(origin);
  }
}
