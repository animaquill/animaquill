import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** Where a file of a package is, as `require.resolve` says it: throws when nobody installed it. */
type Resolve = (id: string) => string;

/**
 * The folder with the files of the fonts: the package of their own that this one depends on, or where
 * there is none `bundled`, which scripts/bundle-fonts.ts fills for a release without it.
 */
export function fontsFolder(
  bundled: string,
  resolve: Resolve = createRequire(import.meta.url).resolve,
): string {
  try {
    return join(dirname(resolve("@animaquill/fonts/package.json")), "files");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
    return bundled;
  }
}
