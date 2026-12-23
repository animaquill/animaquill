import { Emitter } from "../workbench/emitter.ts";

/** Where a part of the page that loads on its own is. */
export type PartState<T> =
  | { readonly kind: "waiting" }
  | { readonly kind: "here"; readonly part: T }
  /** It did not come: no network, or a newer version took its files off the site. */
  | { readonly kind: "missing" };

const WAITING = { kind: "waiting" } as const;
const MISSING = { kind: "missing" } as const;

/**
 * Loads a part of the page once somebody wants it, and says where that is. What failed is tried
 * again the next time it is wanted, unlike with `React.lazy`, which stays failed and takes
 * everything around it down.
 */
export class PartLoader<T> {
  readonly #load: () => Promise<T>;
  readonly #emitter = new Emitter();
  #state: PartState<T> = WAITING;
  #loading: Promise<void> | undefined;

  constructor(load: () => Promise<T>) {
    this.#load = load;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): PartState<T> => this.#state;

  /** Loads it, unless it is here or on its way. Never rejects. */
  want = (): Promise<void> => {
    if (this.#state.kind === "here") return Promise.resolve();
    this.#loading ??= this.#get().finally(() => {
      this.#loading = undefined;
    });
    return this.#loading;
  };

  async #get(): Promise<void> {
    this.#set(WAITING);
    try {
      this.#set({ kind: "here", part: await this.#load() });
    } catch (error) {
      console.warn("A part of the editor did not load", error);
      this.#set(MISSING);
    }
  }

  #set(state: PartState<T>): void {
    if (state === this.#state) return;
    this.#state = state;
    this.#emitter.emit();
  }
}

/** The links to styles that did not come. A browser keeps no other mark of them. */
const failedStyles = new Set<HTMLLinkElement>();
if (typeof addEventListener === "function")
  addEventListener(
    "error",
    ({ target }) => {
      if (target instanceof HTMLLinkElement && target.rel === "stylesheet")
        failedStyles.add(target);
    },
    true,
  );

/**
 * Asks once more for the styles that did not come. The build loads the styles of a part with its
 * code, but only the first time: trying again would bring the code without them.
 */
export async function styleAgain(): Promise<void> {
  const failed = [...failedStyles];
  failedStyles.clear();
  await Promise.all(
    failed.map(
      (link) =>
        new Promise<void>((resolve, reject) => {
          const next = link.cloneNode() as HTMLLinkElement;
          next.addEventListener("load", () => resolve());
          next.addEventListener("error", () => reject(new Error(`No styles: ${next.href}`)));
          link.replaceWith(next);
        }),
    ),
  );
}

const later: (() => Promise<unknown>)[] = [];

/** Something that `loadParts` gets ahead of time. */
export function loadLater(load: () => Promise<unknown>): void {
  later.push(load);
}

/**
 * Gets what shows or runs later, one after the other, so that it is here when the network goes, or
 * when the site gets a newer version while the page is open. What does not come now is asked for
 * again where it is wanted.
 */
export async function loadParts(): Promise<void> {
  for (const load of later) await load().catch(() => {});
}
