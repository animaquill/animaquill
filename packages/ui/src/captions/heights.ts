/** A stretch of the list: rows that show, and how much room those before and after them take. */
export type Part =
  | { readonly kind: "gap"; readonly height: number; readonly before: number }
  | { readonly kind: "row"; readonly index: number };

/**
 * Where every row of a long list is, although only those that show are ever on the page. A row is
 * as high as what it says needs, which only the page knows: until it was there it counts as `guess`
 * says, and from then on as it was.
 */
export class RowHeights {
  readonly #known = new Map<string, number>();
  #width = 0;

  /** Rows are as high as they were only in a list as wide as it was. */
  setWidth(width: number): boolean {
    if (Math.abs(width - this.#width) < 1) return false;
    this.#width = width;
    this.#known.clear();
    return true;
  }

  get width(): number {
    return this.#width;
  }

  /** What a row turned out to be. Returns whether that is news. */
  note(key: string, height: number): boolean {
    if (height <= 0 || Math.abs((this.#known.get(key) ?? -1) - height) < 0.5) return false;
    this.#known.set(key, height);
    return true;
  }

  /** Where each row starts, and at the end how high the list is. */
  offsets(keys: readonly string[], guess: (index: number) => number): Float64Array {
    const offsets = new Float64Array(keys.length + 1);
    for (const [index, key] of keys.entries()) {
      offsets[index + 1] = (offsets[index] as number) + (this.#known.get(key) ?? guess(index));
    }
    return offsets;
  }
}

/** The row at a height of the list. */
export function rowAtHeight(offsets: Float64Array, y: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((offsets[middle] as number) <= y) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, Math.min(low, offsets.length - 2));
}

/**
 * What goes on the page: the rows between two heights with some to spare, and those that have to
 * stay, such as the one people type in, wherever they are.
 */
export function partsOf(
  offsets: Float64Array,
  view: { readonly from: number; readonly to: number; readonly spare: number },
  staying: readonly number[],
): readonly Part[] {
  const count = offsets.length - 1;
  if (count <= 0) return [];
  const first = rowAtHeight(offsets, view.from - view.spare);
  const last = rowAtHeight(offsets, view.to + view.spare);
  const shown = new Set(staying.filter((index) => index >= 0 && index < count));
  for (let index = first; index <= last; index += 1) shown.add(index);
  const parts: Part[] = [];
  let next = 0;
  for (const index of [...shown].toSorted((a, b) => a - b)) {
    const height = (offsets[index] as number) - (offsets[next] as number);
    if (index > next) parts.push({ kind: "gap", height, before: index });
    parts.push({ kind: "row", index });
    next = index + 1;
  }
  const rest = (offsets[count] as number) - (offsets[next] as number);
  if (next < count) parts.push({ kind: "gap", height: rest, before: count });
  return parts;
}
