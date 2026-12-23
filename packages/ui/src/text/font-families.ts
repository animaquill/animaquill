import { fontFamilyOf, fontNames, type FontFamily, type ProjectState } from "@animaquill/core";
import { CHOICES } from "@animaquill/fonts";

/** The fonts people can choose, each once: those of the project, and those that come with the editor. */
export function familiesOf(state: Pick<ProjectState, "assets">): {
  readonly own: readonly FontFamily[];
  readonly builtIn: readonly FontFamily[];
} {
  const all = new Set([...fontNames(state)].map(([, family]) => family));
  const own = [...all].filter(({ files }) => files.some(({ asset }) => asset !== undefined));
  return {
    // Those that people brought in first, by name.
    own: own.toSorted(
      (one, other) =>
        Number(one.builtIn !== undefined) - Number(other.builtIn !== undefined) ||
        one.family.localeCompare(other.family, "zh-CN"),
    ),
    builtIn: CHOICES.flatMap((font) => {
      const family = fontFamilyOf(state, font.family);
      return family?.builtIn === font ? [family] : [];
    }),
  };
}
