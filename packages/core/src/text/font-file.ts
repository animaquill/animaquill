/**
 * What the file of a font says about itself: its name, how heavy it is, whether it leans. Only its
 * tables are read, and nothing of it is trusted: a file that says nothing gives nothing.
 */
export interface FontFacts {
  /** Undefined where the file does not say, or keeps it where nobody here can read it (WOFF2). */
  readonly family?: string;
  /** From and to: a variable font has all in between. */
  readonly weight?: readonly [number, number];
  readonly style?: "normal" | "italic";
}

export type FontFormat = "ttf" | "otf" | "woff" | "woff2" | "collection";

/** Undoes the compression of zlib, which every platform has its own way for. */
export type Inflate = (bytes: Uint8Array) => Promise<Uint8Array>;

const SIGNATURES: Readonly<Record<string, FontFormat>> = {
  "\0\u0001\0\0": "ttf",
  true: "ttf",
  OTTO: "otf",
  wOFF: "woff",
  wOF2: "woff2",
  ttcf: "collection",
};

const tagAt = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** What a file of a font is by how it begins; undefined for anything else. */
export const fontFormatOf = (head: Uint8Array): FontFormat | undefined =>
  Object.hasOwn(SIGNATURES, tagAt(head, 0)) ? SIGNATURES[tagAt(head, 0)] : undefined;

/** No table that says these things is larger, whatever a file claims. */
const MOST_BYTES = 4 * 1024 ** 2;
const MOST_TABLES = 200;
const WANTED = ["name", "OS/2", "fvar"] as const;
type Wanted = (typeof WANTED)[number];

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

async function tablesOf(
  bytes: Uint8Array,
  format: FontFormat,
  inflate: Inflate,
): Promise<ReadonlyMap<string, DataView>> {
  const tables = new Map<string, DataView>();
  const view = viewOf(bytes);
  const packed = format === "woff";
  const [first, step] = packed ? [44, 20] : [12, 16];
  const count = Math.min(view.getUint16(packed ? 12 : 4), MOST_TABLES);
  for (let index = 0; index < count; index += 1) {
    const entry = first + index * step;
    const tag = tagAt(bytes, entry);
    if (!WANTED.includes(tag as Wanted)) continue;
    const from = view.getUint32(entry + (packed ? 4 : 8));
    const size = view.getUint32(entry + (packed ? 8 : 12));
    const whole = packed ? view.getUint32(entry + 12) : size;
    if (from + size > bytes.length || whole > MOST_BYTES) continue;
    const table = bytes.subarray(from, from + size);
    tables.set(tag, viewOf(size < whole ? await inflate(table) : table));
  }
  return tables;
}

/** The languages a name is taken in, the best first, as Windows numbers them. */
const LANGUAGES = [0x0804, 0x1004, 0x0404, 0x0c04, 0x0409];
/** The family with all of its weights, and before that one with four of them at most. */
const FAMILY_NAMES = [16, 1];

/** The family by its `name` table, in Chinese where it has a Chinese name. */
function familyIn(table: DataView): string | undefined {
  const count = table.getUint16(2);
  const words = table.getUint16(4);
  let best: { readonly rank: number; readonly text: string } | undefined;
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 12;
    const platform = table.getUint16(at);
    const id = FAMILY_NAMES.indexOf(table.getUint16(at + 6));
    // Windows and Unicode write two bytes a character. An old Mac says nothing they do not.
    if (id < 0 || (platform !== 3 && platform !== 0)) continue;
    const language = LANGUAGES.indexOf(table.getUint16(at + 4));
    const rank = (language < 0 ? LANGUAGES.length : language) * FAMILY_NAMES.length + id;
    if (best && best.rank <= rank) continue;
    const from = words + table.getUint16(at + 10);
    let text = "";
    for (let read = 0; read + 1 < table.getUint16(at + 8); read += 2) {
      text += String.fromCharCode(table.getUint16(from + read));
    }
    const plain = text.replaceAll(/\p{Cc}/gu, "").trim();
    if (plain !== "") best = { rank, text: plain };
  }
  return best?.text;
}

const isWeight = (weight: number) => weight >= 1 && weight <= 1000;

/** From the lightest to the heaviest of a variable font, by its `fvar` table. */
function weightsIn(table: DataView): readonly [number, number] | undefined {
  const first = table.getUint16(4);
  const count = table.getUint16(8);
  const size = table.getUint16(10);
  for (let index = 0; index < count; index += 1) {
    const at = first + index * size;
    if (tagAt(new Uint8Array(table.buffer, table.byteOffset), at) !== "wght") continue;
    const from = Math.round(table.getInt32(at + 4) / 65_536);
    const to = Math.round(table.getInt32(at + 12) / 65_536);
    if (isWeight(from) && isWeight(to) && from <= to) return [from, to];
  }
  return undefined;
}

/** Reads a table that may be cut off, or point at places it does not have. */
function reading<T>(table: DataView | undefined, read: (table: DataView) => T): T | undefined {
  try {
    return table && read(table);
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** What a file of one font says about itself. Nothing for one that is no font, or many of them. */
export async function readFontFile(
  bytes: Uint8Array,
  inflate: Inflate,
): Promise<FontFacts | undefined> {
  const format = fontFormatOf(bytes);
  if (format === undefined || format === "collection") return undefined;
  if (format === "woff2") return {};
  let tables: ReadonlyMap<string, DataView>;
  try {
    tables = await tablesOf(bytes, format, inflate);
  } catch {
    return {};
  }
  const family = reading(tables.get("name"), familyIn);
  const single = reading(tables.get("OS/2"), (table) => table.getUint16(4));
  const range = reading(tables.get("fvar"), weightsIn);
  const selection = reading(tables.get("OS/2"), (table) => table.getUint16(62));
  const weight =
    range ?? (single !== undefined && isWeight(single) ? ([single, single] as const) : undefined);
  return {
    ...(family !== undefined && { family }),
    ...(weight && { weight }),
    ...(selection !== undefined && { style: selection & 1 ? "italic" : "normal" }),
  };
}

/** What a font is called by its file, where the file itself does not say. */
export function fontNameOfFile(name: string): string {
  const stem = name
    .replace(/\.[^.]*$/, "")
    .replaceAll("_", " ")
    .trim();
  return stem === "" ? name : stem;
}
