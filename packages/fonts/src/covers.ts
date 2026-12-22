declare const atob: (data: string) => string;
declare const btoa: (data: string) => string;

/** Characters as ranges, first and last, in order. */
export type Ranges = readonly (readonly [number, number])[];

/**
 * Ranges as text: how far each starts after the end of the one before, then how much longer than
 * one character it is, as numbers of seven bits a byte, in Base64. The default font has 12,000
 * characters, which come to 13 kB.
 */
export function packRanges(ranges: Ranges): string {
  let bytes = "";
  const put = (value: number) => {
    let rest = value;
    while (rest > 127) {
      bytes += String.fromCharCode((rest & 127) | 128);
      rest >>>= 7;
    }
    bytes += String.fromCharCode(rest);
  };
  let before = 0;
  for (const [first, last] of ranges) {
    put(first - before);
    put(last - first);
    before = last;
  }
  return btoa(bytes);
}

/** What `packRanges` made. Throws where it is no such text. */
export function unpackRanges(packed: string): Ranges {
  const bytes = atob(packed);
  const ranges: [number, number][] = [];
  let at = 0;
  const next = () => {
    let value = 0;
    for (let shift = 0; shift <= 21; shift += 7) {
      if (at >= bytes.length) throw new Error("The characters of a font end too early");
      const byte = bytes.charCodeAt(at);
      at += 1;
      value |= (byte & 127) << shift;
      if (byte < 128) return value;
    }
    throw new Error("The characters of a font have a number that is too large");
  };
  let before = 0;
  while (at < bytes.length) {
    const first = before + next();
    const last = first + next();
    if (last > 0x10ffff) throw new Error("The characters of a font go past the last one");
    ranges.push([first, last]);
    before = last;
  }
  return ranges;
}

/** Whether a character is in ranges. */
export function inRanges(ranges: Ranges, codePoint: number): boolean {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const [first, last] = ranges[middle] as readonly [number, number];
    if (codePoint < first) high = middle - 1;
    else if (codePoint > last) low = middle + 1;
    else return true;
  }
  return false;
}
