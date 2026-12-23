import type { FolderFile, SourceFolder } from "./index.ts";
import { isToolFolder } from "./paths.ts";

/**
 * A zip file as the folder it was made of: what `zipTarget` gives people to keep, or a project
 * folder they zipped themselves. Only the list of its files is read at first, and each file as
 * somebody wants it. Zip files come from anywhere: nothing in one is taken at its word beyond
 * where the file ends.
 */

/** Not a zip file, or one of a kind this cannot read, such as one with a password. */
export class NotAZip extends Error {}

const END = 0x06054b50;
const FAR_END = 0x06064b50;
const FAR_LOCATOR = 0x07064b50;
const ENTRY = 0x02014b50;
const HEADER = 0x04034b50;
const END_BYTES = 22;
/** The end record is the last thing but for a comment, which is no longer than this. */
const MAX_COMMENT = 0xffff;
const OVERFLOW = 0xffffffff;
const MANY_ENTRIES = 0xffff;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED = 1;
/** The list of the files of a project is far below this. */
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024;

interface Entry {
  readonly path: string;
  readonly method: number;
  /** Its bytes in the zip file. */
  readonly packed: number;
  readonly size: number;
  /** Where its header is. */
  readonly offset: number;
}

async function viewOf(file: Blob, from: number, bytes: number): Promise<DataView> {
  if (from < 0 || bytes < 0 || from + bytes > file.size) throw new NotAZip("Cut off");
  return new DataView(await file.slice(from, from + bytes).arrayBuffer());
}

/** Where the list of files is, and how long. */
async function directoryOf(file: Blob): Promise<{ at: number; bytes: number }> {
  const tail = Math.min(file.size, END_BYTES + MAX_COMMENT);
  const view = await viewOf(file, file.size - tail, tail);
  let end = tail - END_BYTES;
  while (end >= 0 && view.getUint32(end, true) !== END) end -= 1;
  if (end < 0) throw new NotAZip("No end record");
  const count = view.getUint16(end + 10, true);
  const bytes = view.getUint32(end + 12, true);
  const at = view.getUint32(end + 16, true);
  if (count !== MANY_ENTRIES && bytes !== OVERFLOW && at !== OVERFLOW) return { at, bytes };
  const locator = await viewOf(file, file.size - tail + end - 20, 20);
  if (locator.getUint32(0, true) !== FAR_LOCATOR) return { at, bytes };
  const far = await viewOf(file, Number(locator.getBigUint64(8, true)), 56);
  if (far.getUint32(0, true) !== FAR_END) throw new NotAZip("No end record of zip64");
  return { at: Number(far.getBigUint64(48, true)), bytes: Number(far.getBigUint64(40, true)) };
}

/** The fields that did not fit, in their order, from the extra field of zip64. */
function* farFields(view: DataView, from: number, to: number): Generator<number> {
  for (let at = from; at + 4 <= to;) {
    const length = view.getUint16(at + 2, true);
    if (view.getUint16(at, true) === 1) {
      for (let field = at + 4; field + 8 <= Math.min(at + 4 + length, to); field += 8) {
        yield Number(view.getBigUint64(field, true));
      }
      return;
    }
    at += 4 + length;
  }
}

async function entriesOf(file: Blob): Promise<readonly Entry[]> {
  const { at: start, bytes } = await directoryOf(file);
  if (bytes > MAX_DIRECTORY_BYTES) throw new NotAZip("Too many files");
  const view = await viewOf(file, start, bytes);
  const utf8 = new TextDecoder();
  const entries: Entry[] = [];
  for (let at = 0; at + 46 <= bytes;) {
    if (view.getUint32(at, true) !== ENTRY) throw new NotAZip("Not an entry");
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const nameEnd = at + 46 + nameLength;
    if (nameEnd + extraLength > bytes) throw new NotAZip("Cut off");
    if ((view.getUint16(at + 8, true) & ENCRYPTED) !== 0) throw new NotAZip("Encrypted");
    const longer = farFields(view, nameEnd, nameEnd + extraLength);
    const field = (offset: number) => {
      const value = view.getUint32(at + offset, true);
      return value === OVERFLOW ? (longer.next().value ?? value) : value;
    };
    // In the order the extra field has them.
    const size = field(24);
    const packed = field(20);
    const offset = field(42);
    const name = utf8.decode(new Uint8Array(view.buffer, at + 46, nameLength));
    const path = name.replaceAll("\\", "/");
    if (!path.endsWith("/")) {
      entries.push({ path, method: view.getUint16(at + 10, true), packed, size, offset });
    }
    at = nameEnd + extraLength + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Lets through as much as the list said there is: a small file cannot turn into an endless one. */
const upTo = (most: number) => {
  let bytes = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > most) throw new NotAZip("More than it said");
      controller.enqueue(chunk);
    },
  });
};

async function contentOf(file: Blob, entry: Entry): Promise<Blob> {
  const header = await viewOf(file, entry.offset, 30);
  if (header.getUint32(0, true) !== HEADER) throw new NotAZip("No header");
  const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  if (start + entry.packed > file.size) throw new NotAZip("Cut off");
  const packed = file.slice(start, start + entry.packed);
  if (entry.method === STORED) return packed;
  if (entry.method !== DEFLATED) throw new NotAZip(`Packed in a way of its own: ${entry.method}`);
  const unpacked = packed
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .pipeThrough(upTo(entry.size));
  return new Response(unpacked).blob();
}

/** What macOS puts next to every file in the zip files it makes. */
const isLeftover = (path: string) => path.startsWith("__MACOSX/");
const isPlain = (path: string) =>
  path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/** Rejects with `NotAZip` where the file is none. */
export async function zipSource(file: File): Promise<SourceFolder> {
  const entries = (await entriesOf(file)).filter(
    ({ path }) =>
      !isLeftover(path) && isPlain(path) && !path.split("/").slice(0, -1).some(isToolFolder),
  );
  // As a rule all of it is in one folder. One that was zipped from inside is not.
  const [top] = entries[0]?.path.split("/") ?? [];
  const inFolder = entries.every(({ path }) => path.startsWith(`${top}/`));
  const cut = inFolder && top !== undefined ? top.length + 1 : 0;
  return {
    name: inFolder && top !== undefined ? top : file.name.replace(/\.zip$/i, ""),
    async *files() {
      for (const entry of entries) {
        const path = entry.path.slice(cut);
        const found: FolderFile = {
          path,
          read: async () =>
            new File([await contentOf(file, entry)], path.split("/").at(-1) as string),
        };
        yield found;
      }
    },
  };
}
