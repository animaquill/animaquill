import type { ProjectState } from "@animaquill/core";
import type { TFunction } from "i18next";
import { cardFor, cardsOf, cleanFileName, type ExportChoice } from "./choice.ts";

/** A name nothing has yet: with a number, where it is taken. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name} ${number}`)) number += 1;
  return `${name} ${number}`;
}

/**
 * What a file is called where nobody named it, without its ending: the project, which version of it
 * where there are several, and what became of it where that is another output.
 */
export function suggestedName(
  t: TFunction,
  { manifest }: Pick<ProjectState, "manifest">,
  choice: ExportChoice,
  taken: ReadonlySet<string>,
  /** The name of the preset of people that it is, if any. */
  own?: string,
): string {
  const { formats, name } = manifest;
  const format = formats.find(({ id }) => id === choice.format);
  const known = cardFor(cardsOf(formats), choice);
  const what = () => {
    if (own !== undefined) return own;
    if (!known) return `${choice.width}x${choice.height}`;
    if (known.preset !== "project") return t(`export.preset.${known.preset}`);
    return formats.length > 1 ? format?.name : undefined;
  };
  const output = what();
  // `3:4` cannot be in the name of a file.
  const full = output === undefined ? name : `${name}-${output.replaceAll(":", "-")}`;
  return freeName(cleanFileName(full) || "video", taken);
}
