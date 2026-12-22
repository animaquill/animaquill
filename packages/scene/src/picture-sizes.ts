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

/**
 * Which sizes the pictures of a running page can have. A page is asked for one size at a time: the
 * next one only goes out once a picture of that came. So there are never more than two to expect,
 * however fast people drag the edge of the preview, and a page that is slow does not get a queue.
 */
export class PictureSizes {
  readonly #view: Pick<SceneView, "width" | "height">;
  #wanted: number;
  /** What the page was told last. */
  #asked: number;
  /** What its pictures had until then, or before the last one came. */
  #before: number | undefined;
  #waiting = true;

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

  arrived(width: number, height: number): Arrival {
    const isOf = (capture: number | undefined) => {
      if (capture === undefined) return false;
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
    if (!isOf(this.#before)) return { kind: "wrong" };
    return this.#waiting ? { kind: "picture", capture: this.#before as number } : { kind: "late" };
  }

  #next(): number | undefined {
    if (this.#waiting) return undefined;
    const has = pixelSizeOf(this.#view, this.#asked);
    const wants = pixelSizeOf(this.#view, this.#wanted);
    if (has.width === wants.width && has.height === wants.height) return undefined;
    this.#before = this.#asked;
    this.#asked = this.#wanted;
    this.#waiting = true;
    return this.#asked;
  }
}
