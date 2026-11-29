import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import type { GitObject, ObjectType } from "../local/objects.ts";

/**
 * A pack of Git objects as `git push` sends one (pack format version 2), written as it goes: the
 * header with how many objects, each object whole (its kind and size, then its bytes deflated),
 * and the SHA-1 of all of it at the end. Never a delta: a project is small text files, of which an
 * archive changes a few, so a pack without deltas is a little larger and in exchange simple,
 * streamed, and what it has is plain to check; the other side packs what it keeps its own way.
 * Only the object being written is in memory.
 */

/** The kinds of objects as a pack numbers them. */
const KINDS: Readonly<Record<ObjectType | "tag", number>> = { commit: 1, tree: 2, blob: 3, tag: 4 };

/** The header of an object in a pack: its kind and its size, in 7 bits a byte after the first 4. */
export const objectHeader = (kind: ObjectType | "tag", size: number): Buffer => {
  const bytes: number[] = [];
  let rest = Math.floor(size / 16);
  let byte = (KINDS[kind] << 4) | (size % 16);
  while (rest > 0) {
    bytes.push(byte | 0x80);
    byte = rest % 128;
    rest = Math.floor(rest / 128);
  }
  bytes.push(byte);
  return Buffer.from(bytes);
};

/** The 12 bytes a pack starts with: "PACK", version 2, and how many objects follow. */
export const packHeader = (count: number): Buffer => {
  const header = Buffer.alloc(12);
  header.write("PACK", 0, "latin1");
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(count, 8);
  return header;
};

/** An object as it goes into a pack: its header and its bytes, deflated. */
export const packedObject = (object: GitObject): Buffer =>
  Buffer.concat([objectHeader(object.type, object.data.length), deflateSync(object.data)]);

/**
 * The pack of these objects, in their order, a piece at a time: `read` gives each by its name, and
 * one it does not give stops the pack (it rejects), so that a pack never goes out with less in it
 * than its header says. `sent` hears how many bytes went, as they go.
 */
export async function* writePack(
  shas: readonly string[],
  read: (sha: string) => Promise<GitObject>,
  sent?: (bytes: number) => void,
): AsyncGenerator<Buffer> {
  const hash = createHash("sha1");
  const out = (piece: Buffer) => {
    hash.update(piece);
    sent?.(piece.length);
    return piece;
  };
  yield out(packHeader(shas.length));
  // Small objects go together, so that a piece is not a few bytes.
  let waiting: Buffer[] = [];
  let waitingBytes = 0;
  for (const sha of shas) {
    const piece = packedObject(await read(sha));
    waiting.push(piece);
    waitingBytes += piece.length;
    if (waitingBytes >= 64 * 1024) {
      yield out(Buffer.concat(waiting));
      waiting = [];
      waitingBytes = 0;
    }
  }
  if (waiting.length > 0) yield out(Buffer.concat(waiting));
  const trailer = hash.digest();
  sent?.(trailer.length);
  yield trailer;
}
