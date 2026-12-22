/** A file of a family, by what faces need to know of it. */
export interface FontFileFacts {
  readonly weight: readonly [number, number];
  readonly style: "normal" | "italic";
}

export interface Face<T> {
  readonly font: T;
  /** The weights to ask for that this file answers. */
  readonly weight: readonly [number, number];
  readonly style: "normal" | "italic";
}

const middle = ({ weight: [from, to] }: FontFileFacts) => (from + to) / 2;

/**
 * Which weights each file of one family stands for: between them, all from 1 to 1000. A browser
 * makes a font bolder by itself where people ask for more than the file says it has, which is no
 * longer the font anybody drew; a file that says it has them all is drawn as it is.
 */
export function facesOf<T extends FontFileFacts>(files: readonly T[]): readonly Face<T>[] {
  return (["normal", "italic"] as const).flatMap((style) => {
    const own = files
      .filter((font) => font.style === style)
      .toSorted((a, b) => middle(a) - middle(b) || a.weight[0] - b.weight[0])
      // Of two that say the same, the first one stands: the other would never be drawn.
      .filter((font, index, all) => index === 0 || middle(font) !== middle(all[index - 1] as T));
    const ends = own.map((font, index) => {
      const next = own[index + 1];
      if (!next) return 1000;
      const [from, to] = [font.weight[1], next.weight[0]];
      return Math.max(1, Math.min(999, Math.floor(from < to ? (from + to) / 2 : to - 1)));
    });
    return own.map((font, index) => ({
      font,
      weight: [index === 0 ? 1 : (ends[index - 1] as number) + 1, ends[index] as number] as const,
      style,
    }));
  });
}

/** A family as a stylesheet has it: under every name in `names`, from the files at `url`. */
export interface FamilyCss<T extends FontFileFacts> {
  readonly names: readonly string[];
  readonly files: readonly T[];
}

const quoted = (text: string) =>
  `"${text.replaceAll(/["\\\n]/g, (char) => `\\${char.codePointAt(0)?.toString(16)} `)}"`;

/**
 * The `@font-face` rules that make families work by name on a page. Every face comes twice under
 * the same description: first with the default font, then with its own file, which goes first for
 * what it has. A character it has not is then drawn with the default font, on every computer, and
 * not with whatever that computer has. A page that asks for another family name is not concerned.
 */
export function fontFacesCss<T extends FontFileFacts>(
  families: readonly FamilyCss<T>[],
  urlOf: (font: T) => string,
  fallback: string | undefined,
): string {
  const face = (name: string, { weight, style }: Omit<Face<T>, "font">, url: string) =>
    `@font-face{font-family:${quoted(name)};src:url(${quoted(url)});font-weight:${weight.join(" ")};font-style:${style};font-display:block}`;
  return families
    .flatMap(({ names, files }) =>
      names.flatMap((name) =>
        facesOf(files).flatMap((each) => {
          const url = urlOf(each.font);
          return fallback === undefined || url === fallback
            ? [face(name, each, url)]
            : [face(name, each, fallback), face(name, each, url)];
        }),
      ),
    )
    .join("\n");
}
