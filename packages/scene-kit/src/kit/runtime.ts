import { random } from "./math.ts";
import { undo, WATCHED } from "./undo.ts";

/**
 * How everything in the kit follows the clip. There is one callback of `aq.frame`, and every part (a
 * timeline, a number that counts, the camera) only ever gets told which moment it is. Nothing here
 * keeps its own time and nothing adds up from frame to frame, so any moment can come after any other.
 */

/** What the kit uses of the global of the scene runtime. */
export interface Aq {
  frame(callback: (seconds: number) => void): () => void;
  param(id: string, seconds?: number): unknown;
  /** How long the clip is, in seconds, on its own clock. It changes when somebody trims the clip. */
  readonly duration: number;
  readonly view: { readonly pixelRatio: number };
}

export interface Part {
  /** Takes back what `finish` did, so that `seek` finds things as it left them. */
  readonly begin?: () => void;
  readonly seek?: (seconds: number) => void;
  /** Goes on top of what every part did. */
  readonly finish?: (seconds: number) => void;
  /** Works out again where things are, after something else may have changed that. */
  readonly measure?: () => void;
  readonly dispose?: () => void;
}

const holder = globalThis as unknown as { aq: Aq };
/** The real one. What the page sees from here on notes what `scene()` reads, see below. */
export const aq = holder.aq;

/** What a run of `build` needs to be random with: the same in every run. */
const BUILD_SEED = 0x2f6e2b1;

/** One unit of length, 1/1080 of the short side, in pixels of CSS. The same as `--u`. */
export const unit = () => Math.min(innerWidth, innerHeight) / 1080;

/** An upright picture, where a line has room for less. The same limit as in kit.css. */
export const isUpright = () => innerWidth / innerHeight <= 0.8;

class Scope {
  readonly parts: Part[] = [];
  /** Something in here went by how wide text is, which is another matter once its font is there. */
  measured = false;
}

const root = new Scope();
let current: Scope = root;

/** What is added while this runs belongs to the scope. */
function within(scope: Scope, run: () => void): void {
  current = scope;
  try {
    run();
  } finally {
    current = root;
  }
}

/** Adds something that follows the clip. What `scene()` adds goes away when it runs again. */
export function addPart(part: Part): void {
  current.parts.push(part);
}

/** Stands for the scene that is being built, or for the page outside of all of them. */
export const currentScope = (): object => current;

export function noteMeasured(): void {
  current.measured = true;
}

interface Read {
  readonly id: string;
  readonly at: number | undefined;
  readonly value: string;
}

const textOf = (value: unknown) => JSON.stringify(value) ?? "";

/** What has to happen to the page after every build, see `text.ts`. */
const afterBuild: (() => void)[] = [];
export const onBuilt = (run: () => void) => void afterBuild.push(run);

/** What the page says by itself, without code: see attributes.ts. */
interface PageBuild {
  readonly isNeeded: () => boolean;
  readonly build: () => void;
}
let pageBuild: PageBuild | undefined;
export const onPageReady = (build: PageBuild) => void (pageBuild = build);

class Built extends Scope {
  /** What it was built with, in order: the function of the scene, and what the page says by itself. */
  readonly #steps: (() => void)[] = [];
  /** How long the clip was, for a scene that asked while it was being built. */
  #duration: number | undefined;
  readonly #reads = new Map<string, Read>();
  readonly #frames: ((seconds: number) => void)[] = [];
  #records: readonly MutationRecord[] = [];
  /** What was in the elements that change with every frame when the page was measured. */
  #filled: readonly { readonly element: Node; readonly nodes: readonly Node[] }[] | undefined;

  noteRead(id: string, at: number | undefined, value: unknown): void {
    this.#reads.set(`${at} ${id}`, { id, at, value: textOf(value) });
  }

  noteDuration(value: number): void {
    this.#duration = value;
  }

  noteFrame(callback: (seconds: number) => void): void {
    this.#frames.push(callback);
  }

  get stale(): boolean {
    if (this.#duration !== undefined && this.#duration !== aq.duration) return true;
    for (const { id, at, value } of this.#reads.values()) {
      if (textOf(aq.param(id, at)) !== value) return true;
    }
    return false;
  }

  /** Does something to the page that `rebuild` can take back and do again. */
  add(step: () => void): void {
    this.#steps.push(step);
    this.#run([step]);
  }

  #run(steps: readonly (() => void)[]): void {
    const observer = new MutationObserver(() => {});
    observer.observe(document, WATCHED);
    // The numbers of a frame are another set for each frame, and this may run on any of them.
    const { random: drawn } = Math;
    Math.random = random(BUILD_SEED);
    try {
      within(this, () => {
        for (const step of [...steps, ...afterBuild]) {
          try {
            step();
          } catch (error) {
            reportError(error);
          }
        }
      });
      if (this.#frames.length > 0 && this.#filled === undefined) this.#fill(observer);
    } finally {
      Math.random = drawn;
      this.#records = [...this.#records, ...observer.takeRecords()];
      observer.disconnect();
    }
  }

  /**
   * What a frame writes takes room, and with nothing in it yet the arrows of the page would end
   * where nothing is. So it gets what it has at the start before anything is measured for good.
   */
  #fill(observer: MutationObserver): void {
    const built = observer.takeRecords();
    for (const callback of this.#frames) {
      try {
        callback(0);
      } catch {
        // It says so itself on the first frame.
      }
    }
    const records = observer.takeRecords();
    this.#records = [...this.#records, ...built, ...records];
    const elements = new Set(
      records.filter(({ type }) => type === "childList").map(({ target }) => target),
    );
    this.#filled = [...elements].map((element) => ({ element, nodes: [...element.childNodes] }));
    for (const part of this.parts) part.measure?.();
  }

  takeBack(): void {
    for (const part of this.parts.toReversed()) part.dispose?.();
    this.parts.length = 0;
    this.#frames.length = 0;
    // Frames went on writing in there, which nobody took notes of.
    for (const { element, nodes } of this.#filled ?? []) {
      (element as ParentNode).replaceChildren(...nodes);
    }
    this.#filled = undefined;
    undo(this.#records);
    this.#records = [];
    this.#reads.clear();
    this.#duration = undefined;
    this.measured = false;
  }

  buildAgain(): void {
    this.#run(this.#steps);
  }
}

const scenes: Built[] = [];

export function scene(build: () => void): void {
  // In another one it is a part of that, which already takes care of everything.
  if (current !== root) {
    build();
    return;
  }
  const built = new Built();
  scenes.push(built);
  built.add(build);
}

/** How long the clip is, for something that is built again when that changes. */
export function clipDuration(): number {
  if (current instanceof Built) current.noteDuration(aq.duration);
  return aq.duration;
}

/** The moment that shows, once there was one. */
let now: number | undefined;

let isPageBuilt = false;
/**
 * What the page says by itself comes after all of the code, which may still write what it is about.
 * It is a part of the last scene, so that both can move the same element.
 */
function buildPage(): void {
  isPageBuilt = true;
  if (!pageBuild || (scenes.length === 0 && !pageBuild.isNeeded())) return;
  if (scenes.length === 0) scenes.push(new Built());
  scenes.at(-1)?.add(pageBuild.build);
}

const everyPart = () => [root, ...scenes].flatMap(({ parts }) => parts);

/** Goes to a moment, after building again what has to be. */
function show(seconds: number | undefined, isOld: (built: Built) => boolean): void {
  // Before anything else, so that a build never sees the page in the middle of leaving.
  for (const part of everyPart()) part.begin?.();
  const old = scenes.filter(isOld);
  // The last one also has what the page says by itself, which can be about what any of them made.
  const last = scenes.at(-1);
  if (old.length > 0 && last && !old.includes(last)) old.push(last);
  for (const built of old.toReversed()) built.takeBack();
  for (const built of old) built.buildAgain();
  if (seconds === undefined) return;
  if (!isPageBuilt) buildPage();
  now = seconds;
  const parts = everyPart();
  for (const part of parts) part.seek?.(seconds);
  for (const part of parts) part.finish?.(seconds);
}

aq.frame((seconds) => show(seconds, ({ stale }) => stale));

/**
 * What the clip says about an element is written on it with `!important`, after every frame. This
 * holds on to that while something changes between two frames.
 */
function keepClipValues(change: () => void): void {
  const kept: { id: string; property: string; value: string }[] = [];
  for (const element of document.querySelectorAll<HTMLElement>("[id][style*='!important']")) {
    for (const property of element.style) {
      if (element.style.getPropertyPriority(property) === "") continue;
      kept.push({ id: element.id, property, value: element.style.getPropertyValue(property) });
    }
  }
  change();
  for (const { id, property, value } of kept) {
    document.getElementById(id)?.style.setProperty(property, value, "important");
  }
}

// A font comes after the code that measured its text, and still before the frame goes out, which
// waits for fonts. So this is the time to measure again.
document.fonts.addEventListener("loadingdone", () => {
  if (!scenes.some(({ measured }) => measured) && !root.measured) return;
  keepClipValues(() => {
    for (const part of root.parts) part.measure?.();
    show(now, ({ measured }) => measured);
  });
});

/** The `aq` the page sees: the same, and what `scene()` does with it is known. */
Object.defineProperty(globalThis, "aq", {
  value: Object.freeze(
    Object.create(aq, {
      param: {
        value: (id: string, at?: number) => {
          const value = aq.param(id, at);
          if (current instanceof Built) current.noteRead(id, at, value);
          return value;
        },
        enumerable: true,
      },
      duration: { get: clipDuration, enumerable: true },
      frame: {
        value: (callback: (seconds: number) => void) => {
          const stop = aq.frame(callback);
          if (current instanceof Built) {
            current.noteFrame(callback);
            addPart({ dispose: stop });
          }
          return stop;
        },
        enumerable: true,
      },
    }),
  ),
  enumerable: true,
  configurable: true,
});
