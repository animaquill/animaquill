/**
 * The fonts scenes can use by their name alone. Only what there is: the files are made when the
 * editor gets built, and come to a scene the way those of a library do (`SceneSource.fonts`), with
 * the faces in `PAGE_STYLES`.
 */
export interface SceneFont {
  /** What it goes by, with its version, such as `noto-sans-sc@2`. */
  readonly id: string;
  /** What scenes write as `font-family`. */
  readonly family: string;
  /** As SPDX writes it. */
  readonly license: string;
}

export const FONTS: readonly SceneFont[] = [];

/** The fonts a text names. One in a comment counts too, which only sends a file too many. */
export const fontsNamedIn = (
  text: string,
  fonts: readonly SceneFont[] = FONTS,
): readonly string[] => fonts.filter(({ family }) => text.includes(family)).map(({ id }) => id);
