import { COVER_BYTES, coverEtag, type ProjectCover } from "@animaquill/host";
import type { Example } from "./examples.ts";

/**
 * The picture an example came with, as the cover of the project made from it, until this browser
 * makes one of its own: undefined where it cannot be had, and cards show a colour and a letter.
 */
export async function coverOfExample(
  { cover, seconds }: Pick<Example, "cover" | "seconds">,
  get: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<ProjectCover | undefined> {
  try {
    const response = await get(cover);
    if (!response.ok) return undefined;
    const picture = await response.blob();
    if (picture.size === 0 || picture.size > COVER_BYTES) return undefined;
    return {
      picture,
      // Older than any the editor makes, which takes its place then.
      at: 0,
      etag: await coverEtag(picture),
      ...(seconds !== undefined && { durationMs: Math.round(seconds * 1000) }),
    };
  } catch {
    return undefined;
  }
}
