import { useMemo, useSyncExternalStore, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useWorkbench } from "../app/context.ts";
import type { ChosenProps } from "../resources/ResourceBrowser.tsx";
import { builtInEffects } from "../resources/effects.ts";
import type { BuiltInCategory } from "../resources/library-state.ts";
import { builtInTransitions } from "../resources/transitions.ts";
import styles from "./AssetsPanel.module.css";
import { EffectsBrowser } from "./EffectsPanel.tsx";
import { SCENE_TEMPLATES } from "../templates/templates.ts";
import { TemplatesBrowser } from "../templates/TemplatesBrowser.tsx";
import { SOUND_CHOICES } from "../templates/sound-templates.ts";
import { SoundsBrowser } from "../templates/SoundsBrowser.tsx";
import { TransitionBrowser } from "./TransitionsPanel.tsx";

/** A kind of things that come with the editor: how many there are, and the list of them. */
interface CategoryDefinition {
  readonly id: BuiltInCategory;
  readonly count: (t: TFunction) => number;
  readonly List: ComponentType<{ readonly chosen: ChosenProps }>;
}

/**
 * What comes with the editor, by kind. A kind that something new comes with only needs a line here:
 * how many there are, and a list of them, which most of the time is a `ResourceBrowser`. One
 * without anything in it does not show.
 */
const CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: "templates",
    count: () => SCENE_TEMPLATES.length,
    List: ({ chosen }) => <TemplatesBrowser chosen={chosen} />,
  },
  {
    id: "sounds",
    count: () => SOUND_CHOICES.length,
    List: ({ chosen }) => <SoundsBrowser chosen={chosen} />,
  },
  {
    id: "transitions",
    count: (t) => builtInTransitions(t, "picture").length,
    List: ({ chosen }) => <TransitionBrowser media="picture" chosen={chosen} />,
  },
  {
    id: "effects",
    count: (t) => builtInEffects(t, "picture").length,
    List: ({ chosen }) => <EffectsBrowser media="picture" chosen={chosen} />,
  },
  {
    id: "soundEffects",
    count: (t) => builtInEffects(t, "sound").length,
    List: ({ chosen }) => <EffectsBrowser media="sound" chosen={chosen} />,
  },
  {
    id: "fades",
    count: (t) => builtInTransitions(t, "sound").length,
    List: ({ chosen }) => <TransitionBrowser media="sound" chosen={chosen} />,
  },
];

/** The side of the assets tab with what comes with the editor: a kind of it at a time. */
export function BuiltInLibrary() {
  const { library } = useWorkbench();
  const { t } = useTranslation();
  const { category, selected, revealed } = useSyncExternalStore(
    library.subscribe,
    library.getSnapshot,
  );
  const shown = useMemo(() => CATEGORIES.filter(({ count }) => count(t) > 0), [t]);
  const current = shown.find(({ id }) => id === category) ?? shown[0];
  if (!current) return null;
  const { List } = current;
  const chosen: ChosenProps = {
    selected,
    revealed,
    onPick: (_ids, { id }, by) => {
      library.select(id);
      // A template has no more to it than its card shows.
      if (by !== "pointer" && !["templates", "sounds"].includes(current.id)) library.inspect(id);
    },
  };
  return (
    <div className={styles.view}>
      <div className={styles.categories} role="radiogroup" aria-label={t("assetPanel.categories")}>
        {shown.map(({ id }) => (
          <label key={id}>
            <input
              type="radio"
              name="built-in-category"
              checked={id === current.id}
              onChange={() => library.show("built-in", id)}
            />
            <span>{t(`assetPanel.category.${id}`)}</span>
          </label>
        ))}
      </div>
      <div className={styles.browser}>
        <List key={current.id} chosen={chosen} />
      </div>
    </div>
  );
}
