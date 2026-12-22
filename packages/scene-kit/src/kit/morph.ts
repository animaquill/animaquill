/** Shapes on their way from one to another, as points along their outline. */

export type Points = readonly (readonly [number, number])[];

const distance = (a: Points, b: Points, shift: number, step: 1 | -1) => {
  const count = a.length;
  let sum = 0;
  for (let index = 0; index < count; index += 1) {
    const [ax, ay] = a[index] as [number, number];
    const [bx, by] = b[(shift + step * index + count * 2) % count] as [number, number];
    sum += (ax - bx) ** 2 + (ay - by) ** 2;
  }
  return sum;
};

const centered = (points: Points): Points => {
  let [x, y] = [0, 0];
  for (const point of points) {
    x += point[0] / points.length;
    y += point[1] / points.length;
  }
  return points.map((point) => [point[0] - x, point[1] - y]);
};

/**
 * The points of `b` in the order that makes the least of the way there: an outline has no start and
 * no direction that anybody sees, and with the wrong ones the shape turns inside out. A line that is
 * open has two ends, so it can only be turned around.
 */
export function aligned(a: Points, b: Points, closed: boolean): Points {
  const [from, to] = [centered(a), centered(b)];
  const count = b.length;
  let best = { shift: 0, step: 1 as 1 | -1, sum: Number.POSITIVE_INFINITY };
  for (const step of [1, -1] as const) {
    const shifts = closed ? count : 1;
    for (let index = 0; index < shifts; index += 1) {
      const shift = closed ? index : step === 1 ? 0 : count - 1;
      const sum = distance(from, to, shift, step);
      if (sum < best.sum) best = { shift, step, sum };
    }
  }
  return b.map(
    (_, index) => b[(best.shift + best.step * index + count * 2) % count] as [number, number],
  );
}

const round = (value: number) => Math.round(value * 100) / 100;

export function pathBetween(a: Points, b: Points, k: number, closed: boolean): string {
  const steps = a.map(([x, y], index) => {
    const [toX, toY] = b[index] as [number, number];
    return `${round(x + (toX - x) * k)} ${round(y + (toY - y) * k)}`;
  });
  return `M${steps.join("L")}${closed ? "Z" : ""}`;
}
