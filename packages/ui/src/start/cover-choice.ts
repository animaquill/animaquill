import { coverEtag, type CoverStore, type ProjectCover } from "@animaquill/host";
import { canvasEncoder, encodeCover } from "../export/cover.ts";
import { autoOf } from "./covers.ts";

/**
 * A cover people choose themselves, from the menu of a card: a picture of theirs, made small in the
 * browser as covers the editor makes are, and kept in this browser as one people chose
 * (`ProjectCover.chosen`), which the editor's covers do not take the place of. Going back to the
 * editor's takes it away again.
 */

/** A picture larger than this is not even read: no picture for a card needs it. */
export const MOST_PICTURE_BYTES = 40 * 1024 * 1024;

export type CoverChoice =
  | "chosen"
  /** It says it is no picture. */
  | "notPicture"
  | "tooLarge"
  /** It could not be read as a picture. */
  | "unreadable"
  /** Not even at the lowest quality is it small enough. */
  | "notSmall"
  | "failed";

export interface CoverChoiceOptions {
  readonly covers: CoverStore;
  /** For tests: a picture of a file. */
  readonly decode?: (file: Blob) => Promise<ImageBitmap>;
  /** For tests: a cover of a picture, see `encodeCover`. */
  readonly encode?: (image: ImageBitmap) => Promise<Blob | undefined>;
  readonly now?: () => number;
}

const decodeFile = (file: Blob) => createImageBitmap(file);
const encodeImage = (image: ImageBitmap) => encodeCover(canvasEncoder(image));

/** Makes `file` the cover of the project this browser keeps by `key`, as one people chose. */
export async function chooseCover(
  key: string,
  file: Blob,
  options: CoverChoiceOptions,
): Promise<CoverChoice> {
  // A file without a type can still be a picture: decoding says.
  if (file.type !== "" && !file.type.startsWith("image/")) return "notPicture";
  if (file.size > MOST_PICTURE_BYTES) return "tooLarge";
  let image: ImageBitmap;
  try {
    image = await (options.decode ?? decodeFile)(file);
  } catch {
    return "unreadable";
  }
  let picture: Blob | undefined;
  try {
    picture = await (options.encode ?? encodeImage)(image);
  } catch (error) {
    console.warn("A chosen cover could not be made small", error);
    return "unreadable";
  } finally {
    image.close();
  }
  if (!picture) return "notSmall";
  try {
    const { covers } = options;
    const [etag, before] = await Promise.all([
      coverEtag(picture),
      covers.read([key]).then((found) => found.get(key)),
    ]);
    // What the editor made stays, to go back to.
    const auto =
      before?.chosen === true
        ? before.auto
        : before && { picture: before.picture, at: before.at, etag: before.etag };
    const cover: ProjectCover = {
      picture,
      at: (options.now ?? Date.now)(),
      etag,
      chosen: true,
      ...(before?.durationMs !== undefined && { durationMs: before.durationMs }),
      ...(before?.made !== undefined && { made: before.made }),
      ...(auto && { auto }),
    };
    await covers.put(key, cover);
    return "chosen";
  } catch (error) {
    console.warn("A chosen cover could not be kept", error);
    return "failed";
  }
}

/**
 * Goes back to the cover the editor made last, or none, until it makes one. Resolves to false where
 * that could not be kept, and nothing changed.
 */
export async function restoreAutoCover(key: string, covers: CoverStore): Promise<boolean> {
  try {
    const before = (await covers.read([key])).get(key);
    if (before?.chosen !== true) return true;
    const auto = autoOf(before);
    await (auto ? covers.put(key, auto) : covers.forget(key));
    return true;
  } catch (error) {
    console.warn("The cover the editor makes could not come back", error);
    return false;
  }
}
