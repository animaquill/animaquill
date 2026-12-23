import { canMix } from "@animaquill/core";
import type { PropertySpec } from "@animaquill/schema";
import type { TFunction } from "i18next";
import type { MenuItem } from "../parts/Menu.tsx";
import type { KeyframeEditor, PropertyAt } from "./editor.ts";
import { extendMenuGroup } from "./shaking.ts";

/** What a row of a property is about: the same one on several clips, or two that are one thing. */
export interface MenuProperty {
  readonly clip: string;
  readonly spec: PropertySpec;
}

export const placesOf = (properties: readonly MenuProperty[]): readonly PropertyAt[] =>
  properties.map(({ clip, spec }) => ({ clip, path: spec.path }));

/** What people can do with the animation of some properties, for the menu of anything about them. */
export function animationGroups(
  t: TFunction,
  keyframes: KeyframeEditor,
  properties: readonly MenuProperty[],
  run: { interp(): void; curves(): void; shaking(): void },
): readonly (readonly MenuItem[])[] {
  const [first] = properties;
  if (!first || first.spec.animatable === false) return [];
  const places = placesOf(properties);
  const animated = places.filter(({ clip, path }) => keyframes.isAnimated(clip, path));
  const [moving] = animated;
  const changeable = places.some(({ clip }) => keyframes.canMove(clip));
  const gradual = canMix(first.spec.type);
  return [
    moving && gradual
      ? [
          {
            id: "interp",
            label: t("keyframes.interpMore"),
            disabled: !changeable,
            run: run.interp,
          },
          { id: "curves", label: t("keyframes.editCurves"), run: run.curves },
        ]
      : [],
    // Without keys there are no ends, and nothing to choose for them.
    extendMenuGroup(t, {
      type: first.spec.type,
      extend: moving && keyframes.extendOf(moving.clip, moving.path),
      shaking: places.some(({ clip, path }) => keyframes.shakingOf(clip, path) !== undefined),
      changeable,
      hasValue: places.some(({ clip, path }) => keyframes.canStartShaking(clip, path)),
      setExtend: (side, mode) => keyframes.setExtend(animated, side, mode),
      shake: () => {
        keyframes.shake(places);
        run.shaking();
      },
    }).filter(({ id }) => moving !== undefined || id === "noise"),
    moving
      ? [
          {
            id: "clear-animation",
            label: t("keyframes.clearAnimation"),
            disabled: !changeable,
            run: () => keyframes.clearAnimation(animated),
          },
        ]
      : [],
  ];
}
