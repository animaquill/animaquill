import type { Box } from "./layout.ts";

/** The line between two boxes: where it goes, as the `d` of a path. */

const round = (value: number) => Math.round(value * 100) / 100;

export type LinkLine = "curve" | "straight" | "elbow";

/**
 * It leaves and arrives in the middle of the sides that face each other: left and right for boxes
 * next to each other, top and bottom for boxes on top of each other. `gap` is what it keeps away from
 * them, and less where the line would get shorter than `least`.
 */
export function linkBetween(a: Box, b: Box, line: LinkLine, most: number, least = 0): string {
  const right = b.x + b.width / 2 >= a.x + a.width / 2;
  const down = b.y + b.height / 2 >= a.y + a.height / 2;
  const across = right ? b.x - (a.x + a.width) : a.x - (b.x + b.width);
  const along = down ? b.y - (a.y + a.height) : a.y - (b.y + b.height);
  const sideways = across >= along;
  const room = sideways ? across : along;
  const gap = Math.min(most, Math.max((room - least) / 2, room * 0.1, 0));
  const [sx, sy] = [right ? 1 : -1, down ? 1 : -1];
  const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const [from, to] = [middle(a), middle(b)];
  const start = sideways
    ? { x: from.x + sx * (a.width / 2 + gap), y: from.y }
    : { x: from.x, y: from.y + sy * (a.height / 2 + gap) };
  const end = sideways
    ? { x: to.x - sx * (b.width / 2 + gap), y: to.y }
    : { x: to.x, y: to.y - sy * (b.height / 2 + gap) };
  const at = (...numbers: number[]) => numbers.map(round).join(" ");
  const first = `M${at(start.x, start.y)}`;
  const last = at(end.x, end.y);
  const flat = Math.abs(sideways ? start.y - end.y : start.x - end.x) < 1;
  if (line === "straight" || flat) return `${first} L${last}`;
  const [halfX, halfY] = [(start.x + end.x) / 2, (start.y + end.y) / 2];
  if (line === "elbow") {
    return sideways
      ? `${first} L${at(halfX, start.y)} L${at(halfX, end.y)} L${last}`
      : `${first} L${at(start.x, halfY)} L${at(end.x, halfY)} L${last}`;
  }
  return sideways
    ? `${first} C${at(halfX, start.y, halfX, end.y)} ${last}`
    : `${first} C${at(start.x, halfY, end.x, halfY)} ${last}`;
}
