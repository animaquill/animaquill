/** The option nearest across in the row above or below, by where they are on the page. */
export function verticalNeighbor(
  options: readonly HTMLElement[],
  from: number,
  down: boolean,
): number {
  const origin = options[from]?.getBoundingClientRect();
  if (!origin) return from;
  const middle = origin.left + origin.width / 2;
  let best = from;
  let bestRow = Infinity;
  let bestAcross = Infinity;
  options.forEach((option, index) => {
    const box = option.getBoundingClientRect();
    const rowDistance = down ? box.top - origin.top : origin.top - box.top;
    if (rowDistance < origin.height / 2) return;
    const across = Math.abs(box.left + box.width / 2 - middle);
    if (
      rowDistance < bestRow - 1 ||
      (Math.abs(rowDistance - bestRow) <= 1 && across < bestAcross)
    ) {
      best = index;
      bestRow = rowDistance;
      bestAcross = across;
    }
  });
  return best;
}
