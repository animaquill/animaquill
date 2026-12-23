import { pixelSizeOf, type SceneView } from "./protocol.ts";

/** What a picture turned out to be. */
export type Arrival =
  /** Of the size the scene was asked for, or of the one before, which shows until that comes. */
  | {
      readonly kind: "picture";
      readonly capture: number;
      /** What to ask the scene for next, as something else was wanted meanwhile. */
      readonly ask?: number;
    }
  /** Of a size from before the one that came last: another one took its place already. */
  | { readonly kind: "late" }
  /** Of a size nobody asked for. */
  | { readonly kind: "wrong" };

/** How long a page gets for a picture of the size it was asked for, when another one is wanted. */
const WAIT_MS = 3000;

/**
 * Which sizes the pictures of a running page can have. A page is asked for one size at a time: the
 * next one only goes out once a picture of that came. So there are hardly ever more than two to
 * expect, however fast people drag the edge of the preview, and a slow page does not get a queue.
 *
 * A picture may never come, as for a size the graphics card has no room for. So after a while the
 * page is asked for what is wanted by then, and a picture that was only late still counts.
 */
export class PictureSizes {
  readonly #view: Pick<SceneView, "width" | "height">;
  #wanted: number;
  /** What the page was told last. */
  #asked: number;
  /** What its pictures had until then, or before the last one came, and what was given up since. */
  #before: readonly number[] = [];
  #waiting = true;
  /** When `giveUp` first saw it wait for this one. */
  #since: number | undefined;

  constructor(view: Pick<SceneView, "width" | "height">, capture: number) {
    this.#view = view;
    this.#wanted = capture;
    this.#asked = capture;
  }

  /** Pictures should have this many pixels for a unit of the world. Gives what to ask the page for. */
  want(capture: number): number | undefined {
    this.#wanted = capture;
    return this.#next();
  }

  /**
   * Has to be called now and then once the page can take pictures. Gives what to ask it for, when
   * what it was asked for did not come in time and something else is wanted.
   */
  giveUp(now: number): number | undefined {
    if (!this.#waiting) return undefined;
    this.#since ??= now;
    return now - this.#since < WAIT_MS ? undefined : this.#ask([...this.#before, this.#asked]);
  }

  arrived(width: number, height: number): Arrival {
    const isOf = (capture: number) => {
      const size = pixelSizeOf(this.#view, capture);
      return size.width === width && size.height === height;
    };
    if (isOf(this.#asked)) {
      this.#waiting = false;
      // Another number that comes down to the same pixels is the same picture.
      const capture = isOf(this.#wanted) ? this.#wanted : this.#asked;
      const ask = this.#next();
      return { kind: "picture", capture, ...(ask !== undefined && { ask }) };
    }
    const before = this.#before.find(isOf);
    if (before === undefined) return { kind: "wrong" };
    return this.#waiting ? { kind: "picture", capture: before } : { kind: "late" };
  }

  #next(): number | undefined {
    return this.#waiting ? undefined : this.#ask([this.#asked]);
  }

  /** Asks for what is wanted, unless that is what the page was asked for last. */
  #ask(before: readonly number[]): number | undefined {
    const has = pixelSizeOf(this.#view, this.#asked);
    const wants = pixelSizeOf(this.#view, this.#wanted);
    if (has.width === wants.width && has.height === wants.height) return undefined;
    this.#before = before;
    this.#asked = this.#wanted;
    this.#waiting = true;
    this.#since = undefined;
    return this.#asked;
  }
}
