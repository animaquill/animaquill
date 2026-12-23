import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { useWorkbench } from "../app/context.ts";
import { fullNameOf } from "../properties/names.ts";
import { aboutProperties, withAi } from "../workbench/ai-menu.ts";
import { InterpBubble, NoiseBubble } from "./KeyPopups.tsx";
import { animationGroups, placesOf, type MenuProperty } from "./animation-menu.ts";

export interface PropertyMenu {
  open(at: { readonly clientX: number; readonly clientY: number }): void;
  openShaking(anchor: DOMRect): void;
  readonly element: ReactNode;
}

type Point = { readonly x: number; readonly y: number };

/**
 * The menu of the right mouse button on a row of a property, the same wherever it shows: how its
 * keys go on, its curve, its ends, shaking, and no more animation. What is about two numbers of one
 * thing or about several clips does it for all of them, as one step.
 */
export function usePropertyMenu(
  label: string,
  properties: readonly MenuProperty[],
  /** What else a row offers, after those. */
  more: () => readonly (readonly MenuItem[])[] = () => [],
): PropertyMenu {
  const workbench = useWorkbench();
  const { keyframes, trials, layout } = workbench;
  const { t } = useTranslation();
  const [menu, setMenu] = useState<Point>();
  const [interpAt, setInterpAt] = useState<DOMRect>();
  const [shakingAt, setShakingAt] = useState<DOMRect>();
  const closeInterp = useCallback(() => setInterpAt(undefined), []);
  const closeShaking = useCallback(() => setShakingAt(undefined), []);
  const places = placesOf(properties);
  const groups = (at: Point) => {
    const anchor = new DOMRect(at.x, at.y, 0, 0);
    const tried = places.filter(({ clip, path }) => keyframes.isTried(clip, path));
    const about = properties.map(({ clip, spec }) => ({
      clip,
      path: spec.path,
      name: properties.length === 1 ? label : fullNameOf(t, spec),
    }));
    return withAi(workbench, aboutProperties(about), [
      ...animationGroups(t, keyframes, properties, {
        interp: () => {
          keyframes.selectKeysOf(places);
          setInterpAt(anchor);
        },
        curves: () => {
          layout.openPanel("keyframes");
          keyframes.showCurves(places.filter(({ clip, path }) => keyframes.isAnimated(clip, path)));
        },
        shaking: () => setShakingAt(anchor),
      }),
      ...more(),
      tried.length > 0
        ? [
            {
              id: "discard",
              label: t("trial.discardProperty"),
              run: () => {
                for (const { clip, path } of tried) trials.discardProperty(clip, path);
              },
            },
          ]
        : [],
    ]).filter((group) => group.length > 0);
  };
  return {
    open: ({ clientX, clientY }) => {
      const at = { x: clientX, y: clientY };
      if (groups(at).length > 0) setMenu(at);
    },
    openShaking: setShakingAt,
    element: (
      <>
        {menu && (
          <PopupMenu
            label={label}
            x={menu.x}
            y={menu.y}
            groups={groups(menu)}
            onClose={() => setMenu(undefined)}
          />
        )}
        {interpAt && <InterpBubble keyframes={keyframes} anchor={interpAt} onClose={closeInterp} />}
        {shakingAt && (
          <NoiseBubble
            keyframes={keyframes}
            properties={properties}
            anchor={shakingAt}
            onClose={closeShaking}
          />
        )}
      </>
    ),
  };
}
