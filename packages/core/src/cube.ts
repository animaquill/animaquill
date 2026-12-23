/**
 * Files of color tables as Adobe describes them (`.cube`), which every editor of pictures and videos
 * writes: which color each color becomes, for a grid of them (`LUT_3D_SIZE`), or for each channel on
 * its own (`LUT_1D_SIZE`).
 */
export interface Cube {
  readonly kind: "3d" | "1d";
  /** How many values it has along each side. */
  readonly size: number;
  /** What the first and the last of them are for, for red, green and blue. */
  readonly low: readonly [number, number, number];
  readonly high: readonly [number, number, number];
  /** Red, green, blue and a 1 for each entry, red going first. */
  readonly table: Float32Array;
}

/** As large as programs write them. More would only take memory. */
const LARGEST_3D = 129;
const LARGEST_1D = 65_536;

/** Whether a file is called what a color table is called. */
export const isCubeName = (name: string): boolean => /\.cube$/i.test(name);

/** Reads a color table. Undefined where the text is none, or not all of one. */
export function parseCube(text: string): Cube | undefined {
  let kind: Cube["kind"] | undefined;
  let size = 0;
  let low: Cube["low"] = [0, 0, 0];
  let high: Cube["high"] = [1, 1, 1];
  let table = new Float32Array(0);
  let count = 0;
  let filled = 0;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const words = line.split(/\s+/);
    const first = words[0] as string;
    if (/^[A-Z_]/i.test(first) && !/^(nan|inf)/i.test(first)) {
      const numbers = words.slice(1).map(Number);
      const three = numbers.length === 3 && numbers.every(Number.isFinite);
      if (first === "LUT_3D_SIZE" || first === "LUT_1D_SIZE") {
        const [wanted = 0] = numbers;
        const is3d = first === "LUT_3D_SIZE";
        const most = is3d ? LARGEST_3D : LARGEST_1D;
        // A file with both is for programs that put one before the other, which nothing here does.
        if (kind || !Number.isInteger(wanted) || wanted < 2 || wanted > most) return undefined;
        kind = is3d ? "3d" : "1d";
        size = wanted;
        count = is3d ? wanted ** 3 : wanted;
        table = new Float32Array(count * 4);
      } else if (first === "DOMAIN_MIN" && three) low = numbers as unknown as Cube["low"];
      else if (first === "DOMAIN_MAX" && three) high = numbers as unknown as Cube["high"];
      else if (/^LUT_[13]D_INPUT_RANGE$/.test(first) && numbers.length === 2) {
        const [from = 0, to = 1] = numbers;
        low = [from, from, from];
        high = [to, to, to];
      }
      // Titles, and whatever else programs write, say nothing about the colors.
      continue;
    }
    const [red = NaN, green = NaN, blue = NaN] = words.map(Number);
    if (filled === count || ![red, green, blue].every(Number.isFinite)) return undefined;
    table.set([red, green, blue, 1], filled * 4);
    filled += 1;
  }
  if (!kind || filled !== count) return undefined;
  if (![0, 1, 2].every((at) => (high[at] as number) > (low[at] as number))) return undefined;
  return { kind, size, low, high, table };
}
