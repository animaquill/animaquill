export type Ordered = { readonly id: string; readonly order: number };

export const sequenceOf = (items: readonly Ordered[]) => items.map(({ id }) => id);
const among = (sequence: readonly string[], kept: ReadonlySet<string>) =>
  sequence.filter((id) => kept.has(id));
export const sameSequence = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * The order of tracks or sections. Numbers say it, but only which is next to which means anything,
 * so the sequences are merged: a side moved something when what it shares with the base is in
 * another order. When only the folder moved things, its order counts; otherwise the editor's does,
 * and when both moved things differently, that is a conflict. The editor's numbers stay where they
 * can. What only one side has goes after what comes before it on that side, and what came last there
 * stays last.
 */
export function mergeOrder(
  base: readonly string[],
  ours: readonly Ordered[],
  theirs: readonly string[],
  present: ReadonlySet<string>,
): { readonly orders: ReadonlyMap<string, number>; readonly conflict: boolean } {
  const mine = sequenceOf(ours);
  const inBase = new Set(base);
  const inMine = new Set(mine);
  const inTheirs = new Set(theirs);
  const theyMoved = !sameSequence(among(base, inTheirs), among(theirs, inBase));
  const iMoved = !sameSequence(among(base, inMine), among(mine, inBase));
  const inAll = new Set(base.filter((id) => inMine.has(id) && inTheirs.has(id)));
  const conflict = theyMoved && iMoved && !sameSequence(among(mine, inAll), among(theirs, inAll));
  const isTheirs = theyMoved && !iMoved;
  const [first, second] = isTheirs ? [theirs, mine] : [mine, theirs];
  const sequence = first.filter((id) => present.has(id));
  const placed = new Set(sequence);
  const inFirst = new Set(sequence);
  second.forEach((id, index) => {
    if (!present.has(id) || placed.has(id)) return;
    placed.add(id);
    // What came last stays last, also when what was before it moved.
    if (!second.slice(index + 1).some((other) => inFirst.has(other))) {
      sequence.push(id);
      return;
    }
    let at = 0;
    for (let back = index - 1; back >= 0; back--) {
      const position = sequence.indexOf(second[back] as string);
      if (position >= 0) {
        at = position + 1;
        break;
      }
    }
    sequence.splice(at, 0, id);
  });
  for (const id of present) if (!placed.has(id)) sequence.push(id);

  const renumbered = () => new Map(sequence.map((id, index) => [id, index]));
  if (isTheirs) return { orders: renumbered(), conflict };
  const known = new Map(ours.map(({ id, order }) => [id, order]));
  const orders = new Map<string, number>();
  let fits = true;
  let index = 0;
  while (index < sequence.length) {
    const order = known.get(sequence[index] as string);
    if (order !== undefined) {
      orders.set(sequence[index] as string, order);
      index++;
      continue;
    }
    // New ones, between two that keep their numbers.
    let end = index;
    while (end < sequence.length && !known.has(sequence[end] as string)) end++;
    const low = index > 0 ? known.get(sequence[index - 1] as string) : undefined;
    const high = end < sequence.length ? known.get(sequence[end] as string) : undefined;
    const count = end - index;
    for (let step = 0; step < count; step++) {
      const value =
        low !== undefined && high !== undefined
          ? low + ((high - low) * (step + 1)) / (count + 1)
          : low !== undefined
            ? low + step + 1
            : high !== undefined
              ? high - (count - step)
              : step;
      if ((low !== undefined && !(value > low)) || (high !== undefined && !(value < high))) {
        fits = false;
      }
      orders.set(sequence[index + step] as string, value);
    }
    index = end;
  }
  return { orders: fits ? orders : renumbered(), conflict };
}
