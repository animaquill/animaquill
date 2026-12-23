/** The font of all text of `aq/kit`, whatever the theme (`--font-body` of kit.css). */
const BODY = "Noto Sans SC";

/** The font of the large text of a theme, where it has one of its own (`--font-display` of kit.css). */
const DISPLAY: Readonly<Record<string, string>> = {
  paper: "Noto Serif SC",
  candy: "ZCOOL KuaiLe",
  blueprint: "Smiley Sans",
};

/**
 * The fonts that a scene which imports `aq/kit` gets from its styles, by their names: the project
 * never sees those styles, so its code does not name them. `texts` are its files and whatever else
 * says the theme, which are the values its parameters have, not all they can have: each of these
 * fonts is megabytes in the project. A theme counts wherever its name stands in quotes, which at
 * most brings a font too many.
 */
export function fontsOfKit(texts: readonly string[]): readonly string[] {
  const themes = Object.entries(DISPLAY).filter(([theme]) => {
    const quoted = new RegExp(`(["'\`])${theme}\\1`);
    return texts.some((text) => quoted.test(text));
  });
  return [BODY, ...themes.map(([, font]) => font)];
}
