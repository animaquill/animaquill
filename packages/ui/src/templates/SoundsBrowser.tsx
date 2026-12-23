import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useWorkbench } from "../app/context.ts";
import { PlayButton } from "../audition/AuditionControls.tsx";
import { textOf } from "../properties/names.ts";
import { addedText } from "../resources/added-text.ts";
import { CardAuditions, type StartedBy } from "../resources/card-audition.ts";
import { useCardPlayer } from "../resources/card-player.ts";
import { SOUND_TEMPLATE_RESOURCE } from "../resources/library-state.ts";
import { useNotice } from "../resources/notice.ts";
import {
  ResourceBrowser,
  type ChosenProps,
  type ResourceIconProps,
} from "../resources/ResourceBrowser.tsx";
import type { Resource } from "../resources/resources.ts";
import { startTemplateDrag } from "./template-drag.ts";
import { SOUND_CHOICES, type SoundChoice } from "./sound-templates.ts";
import cards from "../panels/AssetsPanel.module.css";
import styles from "../panels/TransitionsPanel.module.css";

// What they look like comes with the first of them that shows.
const SoundPicture = lazy(() => import("./SoundPicture.tsx"));

const GROUPS = [...new Set(SOUND_CHOICES.map(({ template }) => template.group))];

const groupName = (t: TFunction, group: string): string =>
  textOf(t, `soundTemplates.group.${group}`, group);

const soundResources = (t: TFunction): readonly Resource<SoundChoice>[] =>
  SOUND_CHOICES.map((one) => ({
    id: `${SOUND_TEMPLATE_RESOURCE}${one.id}`,
    source: { kind: "built-in" },
    type: one.template.group,
    name: one.choice,
    tags: [],
    keywords: [one.template.id, groupName(t, one.template.group)],
    ...(one.seconds !== undefined && { length: one.seconds }),
    data: one,
  }));

interface Playing {
  readonly card: CardAuditions<SoundChoice>;
  toggle(resource: Resource<SoundChoice>, by: StartedBy): void;
}

const PlayingCards = createContext<Playing | undefined>(undefined);
const noSubscription = () => () => {};

function SoundIcon({ resource, playing, focused }: ResourceIconProps<SoundChoice>) {
  const card = useContext(PlayingCards)?.card;
  const { progress } = useCardPlayer(card, resource.id, playing, focused);
  return (
    <Suspense>
      <SoundPicture of={resource.data} progress={progress} />
    </Suspense>
  );
}

/** Playing it, on its card while the pointer is there. The space bar and the menu do the same. */
function SoundTools({ resource }: { readonly resource: Resource<SoundChoice> }) {
  const cardsThatPlay = useContext(PlayingCards);
  const player = useSyncExternalStore(cardsThatPlay?.card.subscribe ?? noSubscription, () =>
    cardsThatPlay?.card.playerOf(resource.id),
  );
  return (
    <span className={cards.play}>
      <PlayButton player={player} onToggle={() => cardsThatPlay?.toggle(resource, "pointer")} />
    </span>
  );
}

const always = () => undefined;
const kindOf = ({ data }: Resource<SoundChoice>) => (data.seconds === undefined ? "music" : "sfx");

/**
 * Music and sound effects among what comes with the editor. Resting on one plays it; dragged onto
 * the timeline, or put at the playhead with a click, which says where it went.
 */
export function SoundsBrowser({ chosen }: { readonly chosen?: ChosenProps }) {
  const { soundTemplates, timeline, resourceHabits: habits } = useWorkbench();
  const { t } = useTranslation();
  const resources = useMemo(() => soundResources(t), [t]);
  const [notice, say] = useNotice();
  const [playing] = useState((): Playing => {
    const card = new CardAuditions<SoundChoice>({
      plays: () => true,
      open: ({ data }) => soundTemplates.open(data),
      // What people play already is not stopped by the pointer on its way.
      rests: () => (timeline.getSnapshot().playing ? undefined : "heard"),
    });
    const toggle: Playing["toggle"] = (resource, by) => {
      void soundTemplates.load().then((loaded) => {
        if (loaded) card.toggle(resource, by);
        else soundTemplates.failed();
      });
    };
    return { card, toggle };
  });
  const { card } = playing;
  useEffect(() => {
    void soundTemplates.load();
    return () => card.stop();
  }, [card, soundTemplates]);

  const add = async ({ id, name, data }: Resource<SoundChoice>) => {
    card.stop();
    const added = await soundTemplates.add(data.id);
    if (!added) {
      say(id, t("assetPanel.failed"), true);
      return;
    }
    habits.used(id);
    const where = addedText(t, added, timeline.model?.rate);
    say(id, `${name}${where}`);
  };

  return (
    <PlayingCards.Provider value={playing}>
      <div
        className={styles.panel}
        onBlur={(event) => {
          // To another card, that one's picture sees to it; anywhere else, it is over.
          const to = event.relatedTarget?.closest("[data-resource]");
          if (!to || !event.currentTarget.contains(to)) card.stop("keys");
        }}
      >
        <ResourceBrowser<SoundChoice>
          tab="sounds"
          label={t("assetPanel.category.sounds")}
          searchLabel={t("soundTemplates.search")}
          resources={resources}
          types={GROUPS}
          defaultGrouping="type"
          typeName={(group) => groupName(t, group)}
          canFavorite
          unavailable={always}
          Icon={SoundIcon}
          Tools={SoundTools}
          kind={kindOf}
          onHover={(resource) => card.hover(resource)}
          onAudition={(resource) => playing.toggle(resource, "keys")}
          onActivate={(resource) => void add(resource)}
          menu={([resource]) =>
            resource
              ? [
                  [
                    {
                      id: "place",
                      label: t("assetPanel.place"),
                      shortcut: "Enter",
                      run: () => void add(resource),
                    },
                    {
                      id: "play",
                      label: t("audition.play"),
                      shortcut: "Space",
                      run: () => playing.toggle(resource, "keys"),
                    },
                  ],
                ]
              : []
          }
          notice={notice}
          onDragStart={({ data }, event) => {
            card.stop();
            startTemplateDrag(event.dataTransfer, soundTemplates.pickOf(data));
          }}
          onDragEnd={({ id }, dropped) => {
            timeline.showDrop(undefined);
            if (dropped) habits.used(id);
          }}
          {...chosen}
        />
      </div>
    </PlayingCards.Provider>
  );
}
