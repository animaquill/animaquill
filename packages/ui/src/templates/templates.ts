import { TEMPLATES, templateOf, type SceneTemplate } from "@animaquill/scene-kit";
import type { ProjectState } from "@animaquill/core";
import type { TFunction } from "i18next";
import { textOf } from "../properties/names.ts";
import { fuzzyMatch } from "../workbench/fuzzy.ts";

/** The scenes that are ready to be used, as people find them: by what they are for. No DOM. */

/** The groups of templates in the order they show. One that is new shows after them. */
const GROUPS: readonly string[] = ["title", "list", "compare", "text", "data", "ending"];

const placeOf = (group: string) => {
  const at = GROUPS.indexOf(group);
  return at === -1 ? GROUPS.length : at;
};

/** By what they are for, and those that go over a video after those that fill the picture. */
export const inOrder = (templates: readonly SceneTemplate[]): readonly SceneTemplate[] =>
  templates.toSorted(
    (a, b) =>
      placeOf(a.group) - placeOf(b.group) ||
      Number(a.overlay ?? false) - Number(b.overlay ?? false),
  );

export const SCENE_TEMPLATES = inOrder(TEMPLATES);

/** The groups that something is in, in order. */
export const groupsOf = (templates: readonly SceneTemplate[]): readonly string[] => [
  ...new Set(inOrder(templates).map(({ group }) => group)),
];

export const groupName = (t: TFunction, group: string): string =>
  textOf(t, `scenePicker.group.${group}`, group);

/** Whether a project is upright, for which there are other pictures of the templates. */
export const isTall = ({ width, height }: { readonly width: number; readonly height: number }) =>
  height > width;

/** The scene with nothing but a stage and a title: it is no template, and can be picked like one. */
export const BLANK = "blank";

/** What the panel to pick from shows: templates by their id, and the blank one at the end. */
export interface PickQuery {
  /** One group, or all of them. */
  readonly group: string | undefined;
  readonly query: string;
  /** What the blank one is called, where it can be picked. */
  readonly blank?: string | undefined;
  /** What a group is called, which finds all that is in it. */
  readonly nameOf: (group: string) => string;
}

export function pickable(
  templates: readonly SceneTemplate[],
  { group, query, blank, nameOf }: PickQuery,
): readonly string[] {
  const typed = query.trim();
  if (typed === "") {
    const shown = templates.filter((one) => group === undefined || one.group === group);
    const ids = shown.map(({ id }) => id);
    return blank !== undefined && group === undefined ? [...ids, BLANK] : ids;
  }
  const scoreOf = (words: readonly string[]) =>
    Math.max(
      ...words.map((text, index) => {
        const match = fuzzyMatch(typed, text);
        // The name counts most: people see it.
        return match ? match.score * (index === 0 ? 1 : 0.6) : Number.NEGATIVE_INFINITY;
      }),
    );
  const all = [
    ...templates.map((one) => ({
      id: one.id,
      score: scoreOf([
        one.name,
        nameOf(one.group),
        one.id,
        ...one.manifest.params.map(({ name }) => name),
      ]),
    })),
    ...(blank === undefined ? [] : [{ id: BLANK, score: scoreOf([blank, BLANK]) }]),
  ];
  return all
    .filter(({ score }) => score > Number.NEGATIVE_INFINITY)
    .toSorted((a, b) => b.score - a.score)
    .map(({ id }) => id);
}

/** The template a clip shows a scene of, also where the code was changed since. */
export function templateOfClip(
  state: ProjectState | undefined,
  source: { readonly kind: string; readonly scene?: unknown } | undefined,
): SceneTemplate | undefined {
  if (!state || source?.kind !== "scene" || typeof source.scene !== "string") return undefined;
  const manifest = Object.hasOwn(state.scenes, source.scene)
    ? state.scenes[source.scene]
    : undefined;
  return manifest?.template === undefined ? undefined : templateOf(manifest.template);
}
