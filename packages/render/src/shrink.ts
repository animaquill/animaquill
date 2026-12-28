import type { Context2D } from "./compose.ts";

/** Something with pixels, that draws a part of itself onto a place of the target. */
export interface Drawable {
  readonly width: number;
  readonly height: number;
  /**
   * What it draws, where the same one always looks the same, such as a frame of a video. One that
   * stands still gets drawn again and again, as when something on it is dragged.
   */
  readonly frame?: object;
  draw(
    target: Context2D,
    sx: number,
    sy: number,
    sWidth: number,
    sHeight: number,
    dx: number,
    dy: number,
    dWidth: number,
    dHeight: number,
  ): void;
}

/** Half as large, but for a hair: rounding is no reason to go over a picture once more. */
const HAIR = 0.01;

/**
 * How many times to halve a picture before it is drawn this much smaller. A browser goes by the four
 * pixels around each point when it draws, so of a picture that gets less than half as large it leaves
 * some out: thin lines break and flicker as they move. Halved, each pixel is what four were, and what
 * is left to do is never less than half. Down to half there is nothing to do.
 */
export function halvingsOf(
  scale: number,
  { width, height }: Pick<Drawable, "width" | "height">,
): number {
  if (!(scale > 0) || scale >= 0.5) return 0;
  const most = Math.ceil(Math.log2(Math.max(width, height, 1)));
  return Math.min(Math.max(Math.ceil(-Math.log2(scale) - HAIR) - 1, 0), most);
}

const half = (size: number) => Math.max(Math.ceil(size / 2), 1);

const drawableOf = (image: CanvasImageSource, width: number, height: number): Drawable => ({
  width,
  height,
  draw: (target, ...where) => target.drawImage(image, ...where),
});

type Sheet = OffscreenCanvasRenderingContext2D;
type MakeSheet = (width: number, height: number) => Sheet;

const makeSheet: MakeSheet = (width, height) => {
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (!context) throw new Error("No 2D context");
  // Takes the place of what was there, see `PassingHalves`.
  context.globalCompositeOperation = "copy";
  return context;
};

function halve(from: Drawable, sheet: Sheet): void {
  const { width, height } = sheet.canvas;
  from.draw(sheet, 0, 0, from.width, from.height, 0, 0, width, height);
}

/** One that is used again and again. */
interface UsedSheet {
  readonly sheet: Sheet;
  /** The frame of the picture that took it last. */
  usedFor: number;
  /** What there is a half of on it, see `Drawable`. */
  holds?: object | undefined;
}

const sizeOf = (width: number, height: number) => `${width}x${height}`;

/**
 * Halves pictures that are there for one frame, such as those of a video, on sheets that are used
 * again. What a frame of the picture took stays for the next one and the one after, however much that
 * is: to make a sheet takes longer than to draw on it. What a sheet has already is not drawn again.
 */
export class PassingHalves {
  readonly #make: MakeSheet;
  readonly #sheets = new Map<string, UsedSheet>();
  #frame = 0;

  constructor(make: MakeSheet = makeSheet) {
    this.#make = make;
  }

  /** What it gives is only good until the next one. */
  of(from: Drawable, halvings: number): Drawable {
    let made = from;
    for (let left = halvings; left > 0; left -= 1) {
      const used = this.#sheet(half(made.width), half(made.height));
      const { sheet } = used;
      if (!from.frame || used.holds !== from.frame) {
        used.holds = undefined;
        halve(made, sheet);
        used.holds = from.frame;
      }
      made = drawableOf(sheet.canvas, sheet.canvas.width, sheet.canvas.height);
    }
    return made;
  }

  /** Whether the first half of it is still there, which is most of the work. */
  has({ width, height, frame }: Drawable): boolean {
    const used = this.#sheets.get(sizeOf(half(width), half(height)));
    return frame !== undefined && used?.holds === frame;
  }

  /** How many sheets there are. */
  get held(): number {
    return this.#sheets.size;
  }

  /** A frame of the picture is done. */
  end(): void {
    for (const [key, { usedFor }] of this.#sheets) {
      if (usedFor < this.#frame - 1) this.#sheets.delete(key);
    }
    this.#frame += 1;
  }

  #sheet(width: number, height: number): UsedSheet {
    const key = sizeOf(width, height);
    const known = this.#sheets.get(key) ?? { sheet: this.#make(width, height), usedFor: 0 };
    known.usedFor = this.#frame;
    this.#sheets.set(key, known);
    return known;
  }
}

/**
 * So many pixels of a picture that stays are halved in one go, which takes a computer without a
 * graphics card about 10 ms.
 */
const STRIP_PIXELS = 2 * 1024 * 1024;

/**
 * The halves of a picture that stays, each made once, when something is that small. All of it at once
 * holds up a computer without a graphics card for a tenth of a second and more, for a large photo. So
 * they are made a strip at a time, ahead of the first frame that needs them, see `getReady`.
 */
export class KeptHalves {
  readonly #make: MakeSheet;
  /** The picture itself, a half of it, a quarter and so on. */
  readonly #made: Drawable[];
  readonly #bitmaps: ImageBitmap[] = [];
  /** At work on the next one. */
  #making: Iterator<void> | undefined;
  #closed = false;

  constructor(picture: Drawable, make: MakeSheet = makeSheet) {
    this.#made = [picture];
    this.#make = make;
  }

  /** At once, with whatever strips there are already. */
  of(halvings: number): Drawable {
    while (this.#made.length <= halvings) this.#goOn();
    return this.#made[halvings] as Drawable;
  }

  /** The closest to it that there is by now, for a picture that waits for nothing. */
  soFar(halvings: number): Drawable {
    return this.#made[Math.min(halvings, this.#made.length - 1)] as Drawable;
  }

  /**
   * Has them made by the time something is drawn from them. Each strip waits for its turn, and when
   * that says no, the rest is left for another time.
   */
  async getReady(halvings: number, turn: () => Promise<boolean>): Promise<void> {
    const isDone = () => this.#closed || this.#made.length > halvings;
    while (!isDone() && (await turn())) if (!isDone()) this.#goOn();
  }

  /** They take a third of what the picture does. */
  close(): void {
    this.#closed = true;
    this.#making = undefined;
    this.#made.length = 1;
    for (const bitmap of this.#bitmaps.splice(0)) bitmap.close();
  }

  #goOn(): void {
    this.#making ??= this.#next();
    if (this.#making.next().done) this.#making = undefined;
  }

  /**
   * What a browser is told to draw it may well leave for later. Only a sheet that is taken away is
   * done, so each strip gets one of its own. Where one ends does not show: each row of the half comes
   * from about two rows that are all in the same strip.
   */
  *#next(): Generator<void, void> {
    const from = this.#made.at(-1) as Drawable;
    const [width, height] = [half(from.width), half(from.height)];
    const whole = this.#make(width, height);
    whole.globalCompositeOperation = "source-over";
    // Its memory comes with the first thing that is drawn there, which takes longer than a strip.
    whole.clearRect(0, 0, 1, 1);
    yield;
    // Two, or a hair less for an odd number of rows.
    const each = from.height / height;
    const most = Math.max(Math.floor(STRIP_PIXELS / from.width / 2), 1);
    for (let y = 0; y < height; y += most) {
      const rows = Math.min(most, height - y);
      const sheet = this.#make(width, rows);
      from.draw(sheet, 0, y * each, from.width, rows * each, 0, 0, width, rows);
      const strip = sheet.canvas.transferToImageBitmap();
      whole.drawImage(strip, 0, y);
      strip.close();
      yield;
    }
    // Of a canvas a browser may take another copy each time it is drawn.
    const bitmap = whole.canvas.transferToImageBitmap();
    this.#bitmaps.push(bitmap);
    this.#made.push(drawableOf(bitmap, bitmap.width, bitmap.height));
  }
}

/** For all pictures of videos, animations and scenes of this page, which are drawn one at a time. */
export const passing = new PassingHalves();

/**
 * Draws a part of a picture, on the same pixels of whatever the matrix says, like `drawImage`: of the
 * picture itself, or of the smaller one that has all there is to see at that size. `unit` is how many
 * pixels of `picture` one of the numbers takes.
 */
export function drawPart(
  target: Context2D,
  picture: Drawable,
  halvesOf: (halvings: number) => Drawable,
  part: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  unit: { readonly x: number; readonly y: number } = { x: 1, y: 1 },
): void {
  const { x, y, width, height } = part;
  const { a, b, c, d } = target.getTransform();
  // By the side where it stays larger, so that it is as sharp as it can be there.
  const scale = Math.max(Math.hypot(a, b) / unit.x, Math.hypot(c, d) / unit.y);
  const halvings = halvingsOf(scale, picture);
  const drawn = halvings === 0 ? picture : halvesOf(halvings);
  const across = unit.x * (drawn.width / picture.width);
  const down = unit.y * (drawn.height / picture.height);
  drawn.draw(target, x * across, y * down, width * across, height * down, x, y, width, height);
}
