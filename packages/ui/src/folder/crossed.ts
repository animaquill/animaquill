/**
 * Whether what somebody wrote over a file of the editor goes from what the editor wrote: it has
 * something that the editor changed with that write. One who wrote at the same moment read the file
 * before, and has none of it. No DOM.
 */
export function hasSeen(before: string, written: string, now: string): boolean {
  const [was, wrote, there] = [before, written, now].map(placesIn);
  if (was && wrote && there) {
    return [...new Set([...was.keys(), ...wrote.keys()])].some(
      (place) => was.get(place) !== wrote.get(place) && wrote.get(place) === there.get(place),
    );
  }
  const [linesBefore, linesWritten, linesNow] = [before, written, now].map(countLines) as [
    ReadonlyMap<string, number>,
    ReadonlyMap<string, number>,
    ReadonlyMap<string, number>,
  ];
  return [...new Set([...linesBefore.keys(), ...linesWritten.keys()])].some((line) => {
    const [a, b, c] = [linesBefore, linesWritten, linesNow].map(
      (lines) => lines.get(line) ?? 0,
    ) as [number, number, number];
    return b > a ? c > a : b < a && c < a;
  });
}

function countLines(text: string): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const line of text.split("\n")) {
    const said = line.trim();
    if (said !== "") counts.set(said, (counts.get(said) ?? 0) + 1);
  }
  return counts;
}

/** Each plain value of a document by where it is, and undefined for what is no document. */
function placesIn(text: string): ReadonlyMap<string, string> | undefined {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return undefined;
  }
  const places = new Map<string, string>();
  const visit = (value: unknown, at: readonly string[]) => {
    if (typeof value !== "object" || value === null) {
      places.set(JSON.stringify(at), JSON.stringify(value));
    } else if (Array.isArray(value)) {
      value.forEach((item: unknown, index) => visit(item, [...at, nameIn(item, index)]));
    } else {
      for (const [key, inner] of Object.entries(value)) visit(inner, [...at, key]);
    }
  };
  visit(document, []);
  return places;
}

/** What tells a thing in a list apart, for one that comes before it not to make it another one. */
function nameIn(item: unknown, index: number): string {
  if (typeof item === "object" && item !== null) {
    const { id, time } = item as { readonly id?: unknown; readonly time?: unknown };
    if (typeof id === "string") return `id ${id}`;
    if (typeof time === "string") return `time ${time}`;
  }
  return String(index);
}
