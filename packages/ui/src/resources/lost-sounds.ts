import type { ProjectState, ResourceUse } from "@animaquill/core";
import type { TFunction } from "i18next";
import type { SoundChoice } from "../media/library.ts";
import type { Dialogs } from "../workbench/dialogs.ts";
import { placeOfUse } from "./use-text.ts";

const USES_IN_DIALOG = 20;

export interface LostSounds {
  /** The name of the asset whose sound plays there. */
  readonly name: string;
  readonly uses: readonly ResourceUse[];
  readonly canKeep: boolean;
}

/** Asks what becomes of the places that would go silent, each of them a click away. */
export async function askAboutLostSounds(
  {
    t,
    dialogs,
    state,
    goTo,
  }: {
    readonly t: TFunction;
    readonly dialogs: Dialogs;
    readonly state: ProjectState;
    readonly goTo: (use: ResourceUse) => void;
  },
  { name, uses, canKeep }: LostSounds,
): Promise<SoundChoice | undefined> {
  const count = uses.length;
  const shown = uses.slice(0, USES_IN_DIALOG);
  const answer = await dialogs.choose({
    title: t("library.lostSound.title", { name, interpolation: { escapeValue: false } }),
    message: t("library.lostSound.message", { count }),
    details: [
      {
        title: t("library.lostSound.uses"),
        items: [
          ...shown.map((use) => ({ label: placeOfUse(t, state, use), show: () => goTo(use) })),
          ...(count > shown.length
            ? [t("library.uses.more", { count: count - shown.length })]
            : []),
        ],
      },
    ],
    choices: [
      { id: "lose", label: t("library.lostSound.lose"), kind: "danger" },
      ...(canKeep
        ? [{ id: "keep", label: t("library.lostSound.keep"), kind: "primary" } as const]
        : []),
    ],
  });
  return answer === "keep" || answer === "lose" ? answer : undefined;
}
