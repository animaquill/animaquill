/** The place in the middle, and those behind it. */
const middleOf = (origins: readonly string[]): number => Math.floor(origins.length / 2);

/**
 * Where scenes run for pictures on clips: always the same place, as long as it is good. The preview
 * goes through the origins from one end and exports from the other, so this is one in the middle.
 * `origins` are those of the page, in their own order: from the other end it would be another one.
 */
export function pictureOrigin(
  origins: readonly string[],
  retired: readonly string[] = [],
): string | undefined {
  const middle = middleOf(origins);
  return [...origins.slice(middle), ...origins.slice(0, middle)].find(
    (origin) => !retired.includes(origin),
  );
}

export interface AuditionPlace {
  /** Where its scene may run, from the first one on. */
  readonly origins: readonly string[];
  /** It is out of the page. `isInDoubt` where its scene had not said a word by then. */
  readonly give: (isInDoubt: boolean) => void;
}

/**
 * Where scenes run that play on their own, each audition on an origin of its own. Two scenes on one
 * hang together, see `OriginPool`, and then the one that did nothing would count as one that hangs,
 * too, which nothing in this page runs by itself any more.
 *
 * Every compositor has a pool of its own, which knows nothing of the others. The preview starts with
 * the first of the origins, exports with the last, and small pictures keep to the one in the middle,
 * see `pictureOrigin`, where everybody else goes last. These go from there towards the first.
 */
export class AuditionOrigins {
  /** The next one to go to comes first. */
  #order: readonly string[];
  readonly #used = new Set<string>();

  constructor(origins: readonly string[]) {
    const middle = middleOf(origins);
    this.#order = [...origins.slice(middle), ...origins.slice(0, middle)].toReversed();
  }

  /** `retired` are those where nothing starts any more. */
  take(retired: readonly string[] = []): AuditionPlace {
    const isFree = (origin: string) => !this.#used.has(origin) && !retired.includes(origin);
    const own = this.#order.find(isFree) ?? this.#order[0];
    if (own === undefined) return { origins: [], give: () => {} };
    const others = this.#order.filter((origin) => origin !== own);
    this.#used.add(own);
    return {
      origins: [own, ...others.filter(isFree), ...others.filter((origin) => !isFree(origin))],
      give: (isInDoubt) => {
        this.#used.delete(own);
        // It may hang there, and a page that is gone can leave that behind for minutes.
        if (isInDoubt) this.#order = [...this.#order.filter((origin) => origin !== own), own];
      },
    };
  }
}
