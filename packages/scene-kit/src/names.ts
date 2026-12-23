/**
 * What the editor has built in for scenes, the libraries here and the fonts they name, goes into the
 * sandbox as files, next to the files of the project, and this folder is where they are. No project can have it: scenes are
 * in `scenes/`, and shared code is in `code/`.
 */
export const BUILT_IN_FOLDER = "aq-lib/";

/**
 * A stylesheet that goes first into the page of every scene that gets the files it is with: the
 * faces of a font, the styles of a library. What the project says about the same things wins.
 */
export const PAGE_STYLES = "page.css";

/** Where a file of something built in is, for a scene. */
export const builtInPath = (id: string, file: string) => `${BUILT_IN_FOLDER}${id}/${file}`;

export const isBuiltInPath = (path: string) => path.startsWith(BUILT_IN_FOLDER);

/** The stylesheets for the start of the page, of all the files a scene got. */
export const pageStylesIn = (paths: Iterable<string>): readonly string[] =>
  [...paths].filter((path) => isBuiltInPath(path) && path.endsWith(`/${PAGE_STYLES}`)).toSorted();
