const WIDTH = 100;

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

const isContainer = (value: Json): value is readonly Json[] | { readonly [key: string]: Json } =>
  typeof value === "object" && value !== null;

/** Lists of plain values and objects made of them can share a line. */
function isCompact(value: Json): boolean {
  if (!isContainer(value)) return true;
  if (Array.isArray(value)) return value.every((item) => !isContainer(item));
  return Object.values(value as object).every(
    (item: Json) => !isContainer(item) || (Array.isArray(item) && isCompact(item)),
  );
}

function inline(value: Json): string {
  if (!isContainer(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(inline).join(", ")}]`;
  const entries = Object.entries(value).map(
    ([key, item]) => `${JSON.stringify(key)}: ${inline(item)}`,
  );
  return entries.length > 0 ? `{ ${entries.join(", ")} }` : "{}";
}

function render(value: Json, indent: string, prefix: number): string {
  if (!isContainer(value)) return JSON.stringify(value);
  if (isCompact(value)) {
    const flat = inline(value);
    if (indent.length + prefix + flat.length <= WIDTH) return flat;
  }
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const items = value.map((item) => inner + render(item, inner, 1));
    return `[\n${items.join(",\n")}\n${indent}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  const lines = entries.map(([key, item]) => {
    const name = `${JSON.stringify(key)}: `;
    return inner + name + render(item, inner, name.length + 1);
  });
  return `{\n${lines.join(",\n")}\n${indent}}`;
}

/**
 * Writes a document the one way it is always written, so that saving twice changes nothing and a
 * Git diff shows real changes only. Small things such as a keyframe stay on one line.
 */
export function stringifyDocument(value: unknown): string {
  const plain = JSON.parse(JSON.stringify(value)) as Json;
  return `${render(plain, "", 0)}\n`;
}

/**
 * What `JSON.parse` says is wrong with a text, always with the line and column where they can be
 * told: Chrome and Node leave them out for a character that cannot be there, and quote the text
 * around it instead, up to 10 characters to each side.
 */
export function jsonFault(text: string, { message }: Error): string {
  const said = /^Unexpected token '(.+?)', (\.\.\.)?"(.*)"(?:\.\.\.)? is not valid JSON$/s.exec(
    message,
  );
  if (!said) return message;
  const [, token = "", cut, around = ""] = said;
  const piece = text.indexOf(around);
  const inside = cut ? 10 : around.indexOf(token);
  // Told apart only where the text has it once: else what it quotes has to do.
  const once = cut
    ? text.indexOf(around, piece + 1) < 0 && around.startsWith(token, inside)
    : around.indexOf(token, inside + 1) < 0;
  if (piece < 0 || inside < 0 || !once) return message;
  const before = text.slice(0, piece + inside).split("\n");
  return `${message} (line ${before.length} column ${(before.at(-1) ?? "").length + 1})`;
}
