import { AudioWaveform, Film, Plus, Upload, TriangleAlert, X } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  createContext,
  type ClipboardEvent,
  useCallback,
  useContext,
} from "react";
import { useTranslation } from "react-i18next";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { useWorkbench } from "../app/context.ts";
import { NO_PROGRESS } from "../folder/assets.ts";
import { lengthText } from "../resources/ProjectIcon.tsx";
import { ResourceBrowser, type ChosenBy } from "../resources/ResourceBrowser.tsx";
import { PROJECT_TYPES, type ProjectItem } from "../resources/project-resources.ts";
import { resourceTypeName } from "../resources/type-names.ts";
import { type Resource, SORTINGS } from "../resources/resources.ts";
import { useNotice } from "../resources/notice.ts";
import { addedText } from "../resources/added-text.ts";
import { hasTarget } from "../text/actions.ts";
import { mediaDrag } from "../timeline/media-drag.ts";
import styles from "./AssetsPanel.module.css";
import { PlayButton } from "../audition/AuditionControls.tsx";
import { IconButton } from "../parts/Button.tsx";
import type { ClipKind } from "../parts/Chip.tsx";
import { Progress } from "../parts/Progress.tsx";
import { Tabs } from "../parts/Tabs.tsx";
import { CardAudition, CardPicture } from "../resources/CardPicture.tsx";
import { CardAuditions, plays } from "../resources/card-audition.ts";
import { type ResourceItem, useResourceCatalog } from "../resources/catalog.ts";
import type { LibrarySide } from "../resources/library-state.ts";
import { placeable, usePlacing } from "../resources/placing.ts";
import { useResourceActions } from "../resources/resource-actions.ts";
import { useStable } from "../resources/stable.ts";
import { FADE_TYPES, TRANSITION_TYPES } from "../resources/transitions.ts";
import type { MediaPick } from "../timeline/editor.ts";
import { BuiltInLibrary } from "./BuiltInLibrary.tsx";
import { aboutItem, withAi } from "../workbench/ai-menu.ts";

/** What a drag from this list carries, for other windows: here the timeline asks `mediaDrag`. */
export const ASSET_DRAG_TYPE = "application/x-animaquill-asset";
export const SCENE_DRAG_TYPE = "application/x-animaquill-scene";
export const SOUND_DRAG_TYPE = "application/x-animaquill-sound";
/** Along with an asset: only its picture, or only its sound, as "video" or "audio". */
export const ASSET_PART_DRAG_TYPE = "application/x-animaquill-asset-part";

/** The two halves of a video with sound, which can go on the timeline one without the other. */
const HALVES = ["video", "audio"] as const;
type Half = (typeof HALVES)[number];

const SIDES: readonly LibrarySide[] = ["project", "built-in"];

/** The types this tab lists, what is missing among them, in the order they show. */
const TYPES: readonly string[] = [
  ...PROJECT_TYPES,
  ...TRANSITION_TYPES,
  ...FADE_TYPES,
  "effect",
  "library",
];

/** Whether a resource is a video with sound, whose picture and sound can go on their own. */
const hasHalves = ({ data }: Resource<ResourceItem>): boolean =>
  data.kind === "project" &&
  data.item.kind === "asset" &&
  data.item.asset.kind === "video" &&
  data.item.asset.info?.hasAudio === true;

/** What the font of the project is called that a resource is, where it is one. */
const fontIn = ({ data }: Resource<ResourceItem>): string | undefined =>
  data.kind === "project" && data.item.kind === "asset" ? data.item.asset.font?.family : undefined;

const DRAG_TYPES: Readonly<Record<ProjectItem["kind"], string>> = {
  asset: ASSET_DRAG_TYPE,
  scene: SCENE_DRAG_TYPE,
  sound: SOUND_DRAG_TYPE,
};

const noSubscription = () => () => {};
const noProgress = () => NO_PROGRESS;

/**
 * The assets tab: what the project has, and what comes with the editor, in one place to find, look
 * at, listen to and use. A click puts something on the timeline at the playhead; the keys, a click
 * with Ctrl and the menu choose it to look after it, with its details in the properties. Bringing
 * files in happens here too: they are dropped, pasted or chosen.
 */
export function AssetsPanel() {
  const workbench = useWorkbench();
  const { library } = workbench;
  const { t } = useTranslation();
  const { side } = useSyncExternalStore(library.subscribe, library.getSnapshot);
  const [over, setOver] = useState(false);

  /** What came in is chosen, so that people see which it is. */
  const bringIn = (files: Promise<readonly string[]>) =>
    void files.then((ids) => workbench.chooseAssets(ids));

  const hasFiles = (event: DragEvent) => {
    const { types } = event.dataTransfer;
    return (
      types.includes("Files") || (types.includes("text/uri-list") && types.includes("text/html"))
    );
  };
  // On entering too: the browser goes by the last of the two, and the element under the pointer
  // changes as the panel shows that it takes them.
  const takeFiles = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setOver(true);
  };

  return (
    <div
      className={styles.panel}
      data-dropping={over ? "" : undefined}
      onDragEnter={takeFiles}
      onDragOver={takeFiles}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        bringIn(workbench.importDropped(event.dataTransfer));
      }}
      onPaste={(event: ClipboardEvent<HTMLDivElement>) => {
        if (event.clipboardData.files.length === 0) return;
        event.preventDefault();
        bringIn(workbench.importPasted(event.clipboardData));
      }}
    >
      <div className={styles.top}>
        <Tabs
          label={t("assetPanel.sides.label")}
          value={side}
          tabs={SIDES.map((id) => ({ id, label: t(`assetPanel.sides.${id}`) }))}
          onChange={(id) => library.show(id)}
        />
        {side === "project" && <ImportTools onImport={() => bringIn(workbench.pickFiles())} />}
      </div>
      {side === "project" ? <ProjectLibraryView /> : <BuiltInLibrary />}
    </div>
  );
}

function ProjectLibraryView() {
  const workbench = useWorkbench();
  const { timeline, library, text, projectFolders: folders } = workbench;
  const { t } = useTranslation();
  const { own, gone } = useResourceCatalog();
  const snapshot = useSyncExternalStore(library.subscribe, library.getSnapshot);
  const inFolder = useSyncExternalStore(
    folders?.subscribe ?? noSubscription,
    () => folders?.getSnapshot().open !== undefined,
  );
  /** Only what is missing, since so many things were shown from elsewhere: another ends that. */
  const [goneSince, setGoneSince] = useState<number>();
  const [renaming, setRenaming] = useState<string>();
  const [notice, say] = useNotice();
  const actions = useResourceActions();
  const { picks, place } = usePlacing();
  const [card] = useState(() => new CardAuditions(workbench.audition));
  useEffect(() => () => card.stop(), [card]);
  // What `,` and `.` put on the timeline goes with the tab: closed, it is no longer chosen, unless
  // its details still show in the properties.
  useEffect(
    () => () => {
      if (library.getSnapshot().inspected === undefined) library.select(undefined);
    },
    [library],
  );
  // The last missing one is back: all of them again.
  const { revealed, selected } = snapshot;
  const showsGone = goneSince === revealed && gone.length > 0;
  if (goneSince !== undefined && !showsGone) setGoneSince(undefined);

  const unavailable = (resource: Resource<ResourceItem>) => {
    if (placeable([resource]).length > 0 || fontIn(resource) !== undefined) return undefined;
    const isMissing = resource.data.kind === "missing";
    return {
      reason: t(isMissing ? "assetPanel.why.missing" : "assetPanel.why.file"),
      draggable: false,
    };
  };

  /** A click on a font writes the selected texts in it. */
  const useFont = async (resource: Resource<ResourceItem>, family: string) => {
    if (!hasTarget(text.target)) say(resource.id, t("assetPanel.why.font"), undefined, true);
    else if (await text.setFont(family)) say(resource.id, t("assetPanel.fontUsed"), "✓");
  };

  /** A click puts it at the playhead, and says where it went, or why it did not. */
  const addToTimeline = (resources: readonly Resource<ResourceItem>[], only?: Half) => {
    const [first, more] = resources;
    if (!first) return;
    card.stop();
    const added = place(resources, only);
    if (!added) {
      say(first.id, t("assetPanel.failed"), undefined, true);
      return;
    }
    const where = addedText(t, added, timeline.model?.rate);
    const what = more ? t("assetPanel.several", { count: resources.length }) : first.name;
    say(first.id, `${what}${where}`, `✓ ${where}`);
  };

  const startDrag = (
    resource: Resource<ResourceItem>,
    event: DragEvent<HTMLElement>,
    all: readonly Resource<ResourceItem>[],
    only?: Half,
  ) => {
    const { data } = resource;
    if (data.kind !== "project") return;
    card.stop();
    event.dataTransfer.setData(DRAG_TYPES[data.item.kind], data.item.id);
    if (only) event.dataTransfer.setData(ASSET_PART_DRAG_TYPE, only);
    event.dataTransfer.effectAllowed = "copy";
    const dragged: readonly MediaPick[] = picks(all, only);
    mediaDrag.start(...dragged);
  };

  const halves = useStable<HalvesOfVideos>({
    place: (resource, half) => addToTimeline([resource], half),
    drag: (resource, event, half) => startDrag(resource, event, [resource], half),
  });

  const menuOf = (
    resources: readonly Resource<ResourceItem>[],
  ): readonly (readonly MenuItem[])[] => {
    const [resource, more] = resources;
    if (!resource) return [];
    const { data } = resource;
    const going = placeable(resources).length;
    const groups: (readonly MenuItem[])[] = [
      going === 0
        ? []
        : [
            {
              id: "place",
              label: more ? t("assetPanel.placeSeveral", { count: going }) : t("assetPanel.place"),
              ...(!more && { shortcut: "Enter" }),
              run: () => addToTimeline(resources),
            },
            ...(!more && hasHalves(resource)
              ? HALVES.map((half) => ({
                  id: `only-${half}`,
                  label: t(`assetPanel.only.${half}`),
                  run: () => addToTimeline([resource], half),
                }))
              : []),
          ],
      more
        ? []
        : [
            ...(plays(resource)
              ? [
                  {
                    id: "play",
                    label: t("audition.play"),
                    shortcut: "Space",
                    run: () => card.toggle(resource, "keys"),
                  },
                ]
              : []),
            {
              id: "details",
              label: t("resources.details"),
              run: () => workbench.inspectResource(resource.id),
            },
            ...(data.kind === "project" && data.item.kind !== "asset"
              ? [
                  {
                    id: "code",
                    label: t("library.actions.code"),
                    run: () => workbench.openResource(resource.id),
                  },
                ]
              : []),
          ],
      ...actions.menu(resources, ({ id }) => setRenaming(id)),
    ];
    return groups.filter((group) => group.length > 0);
  };

  const onPick = (ids: ReadonlySet<string>, last: Resource<ResourceItem>, by: ChosenBy) => {
    const chosen = ids.has(last.id) ? last.id : [...ids].at(-1);
    library.pick(ids, chosen);
    // On its way to the timeline its details would only flash up; looking at it, they show.
    if (by !== "pointer") library.inspect(ids.size === 1 ? chosen : undefined);
  };

  return (
    <CardAudition.Provider value={card}>
      <Halves.Provider value={halves}>
        <div
          className={styles.view}
          onBlur={(event) => {
            // To another card, that one's picture sees to it; anywhere else, it is over.
            const to = event.relatedTarget?.closest("[data-resource]");
            if (!to || !event.currentTarget.contains(to)) card.stop("keys");
          }}
        >
          {gone.length > 0 && (
            <button
              type="button"
              className={styles.gone}
              aria-pressed={showsGone}
              onClick={() => setGoneSince(showsGone ? undefined : revealed)}
            >
              <TriangleAlert size={14} aria-hidden />
              <span>{t("assetPanel.gone", { count: gone.length })}</span>
              <span className={styles.goneWord}>
                {t(showsGone ? "assetPanel.showAll" : "assetPanel.showGone")}
              </span>
            </button>
          )}
          <div className={styles.browser}>
            <ResourceBrowser<ResourceItem>
              tab="assets"
              label={t("panel.assets.title")}
              searchLabel={t("assetPanel.search")}
              resources={showsGone ? gone : own}
              types={TYPES}
              defaultGrouping="type"
              sortings={SORTINGS}
              typeName={(type) => resourceTypeName(t, type)}
              empty={t(inFolder ? "assets.emptyFolder" : "assets.empty")}
              unavailable={unavailable}
              Icon={CardPicture}
              onActivate={(resource) => {
                const family = fontIn(resource);
                if (family === undefined) addToTimeline([resource]);
                else void useFont(resource, family);
              }}
              selected={selected}
              picked={snapshot.picked}
              revealed={revealed}
              pointed={snapshot.pointed}
              inspected={snapshot.inspected}
              onPick={onPick}
              onHover={(resource) => card.hover(resource)}
              onAudition={(resource) => card.toggle(resource, "keys")}
              onRename={actions.rename}
              renaming={renaming}
              onRenaming={setRenaming}
              onRemove={(resources) => void actions.remove(resources)}
              about={aboutOf}
              kind={kindOf}
              Tools={CardTools}
              markOf={markOf}
              menu={(resources) => withAi(workbench, aboutOne(resources), menuOf(resources))}
              notice={notice}
              canDrag={(resource) => placeable([resource]).length > 0}
              onDragStart={startDrag}
              onDragEnd={(resource, dropped) => {
                if (dropped) workbench.resourceHabits.used(resource.id);
              }}
            />
          </div>
          <ImportStrip />
        </div>
      </Halves.Provider>
    </CardAudition.Provider>
  );
}

/** Putting only the picture or only the sound of a video on the timeline, from its card. */
interface HalvesOfVideos {
  place(resource: Resource<ResourceItem>, half: Half): void;
  drag(resource: Resource<ResourceItem>, event: DragEvent<HTMLElement>, half: Half): void;
}

const Halves = createContext<HalvesOfVideos | undefined>(undefined);

/**
 * On a card while the pointer is there: playing it, and the picture and the sound of a video on
 * their own, as Premiere has them under its source monitor: dragged from there, or a click puts one
 * at the playhead. The menu and the keys have the same.
 */
function CardTools({ resource }: { readonly resource: Resource<ResourceItem> }) {
  const card = useContext(CardAudition);
  const halves = useContext(Halves);
  const { t } = useTranslation();
  const player = useSyncExternalStore(card?.subscribe ?? noSubscription, () =>
    card?.playerOf(resource.id),
  );
  return (
    <>
      {plays(resource) && (
        <span className={styles.play}>
          <PlayButton player={player} onToggle={() => card?.toggle(resource, "pointer")} />
        </span>
      )}
      {hasHalves(resource) && (
        <span className={styles.halves}>
          {HALVES.map((half) => {
            const Icon = half === "video" ? Film : AudioWaveform;
            return (
              <span
                key={half}
                className={styles.half}
                data-only={half}
                title={t(`assetPanel.only.${half}`)}
                aria-hidden
                draggable
                onDragStart={(event) => {
                  // The card under it would carry all of it.
                  event.stopPropagation();
                  halves?.drag(resource, event, half);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  halves?.place(resource, half);
                }}
              >
                <Icon size={13} />
              </span>
            );
          })}
        </span>
      )}
    </>
  );
}

/** What of the project it is, for the dot that says AI is at it or changed it last. */
const markOf = ({ data }: Resource<ResourceItem>) =>
  data.kind === "project" ? data.item : undefined;

/** The colour a thing has on the timeline too, for the bar beside its name. */
const kindOf = ({ data }: Resource<ResourceItem>): ClipKind | undefined => {
  if (data.kind !== "project") return undefined;
  const { item } = data;
  if (item.kind !== "asset") return item.kind === "scene" ? "scene" : "voice";
  switch (item.asset.kind) {
    case "video":
    case "image":
      return item.asset.kind;
    case "audio":
      return "voice";
    case "font":
      return "text";
    default:
      return undefined;
  }
};

/** The one thing of the project a menu is about, for AI; several or a missing one are none. */
const aboutOne = ([resource, more]: readonly Resource<ResourceItem>[]) =>
  aboutItem(resource?.data.kind === "project" && !more ? resource.data.item : undefined);

/** What a list says beside a name: how long it plays, and how large its picture is. */
function aboutOf({ data, length }: Resource<ResourceItem>): string | undefined {
  const info =
    data.kind === "project" && data.item.kind === "asset" ? data.item.asset.info : undefined;
  const parts = [
    ...(info?.width && info.height ? [`${info.width}×${info.height}`] : []),
    ...(length === undefined ? [] : [lengthText(length)]),
  ];
  return parts.length > 0 ? parts.join("  ") : undefined;
}

/** Bringing files in, and what can be made here from nothing. */
function ImportTools({ onImport }: { readonly onImport: () => void }) {
  const { timeline, sceneTemplates } = useWorkbench();
  const { t } = useTranslation();
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number }>();
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setMenu(undefined);
    button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <IconButton
        ref={button}
        label={t("assets.new")}
        aria-haspopup="menu"
        aria-expanded={menu !== undefined}
        onClick={(event) => {
          // Under the button, on a layer of its own: the tab is narrow and cuts off what is in it.
          const box = event.currentTarget.getBoundingClientRect();
          setMenu(menu ? undefined : { x: box.left, y: box.bottom + 4 });
        }}
      >
        <Plus size={16} aria-hidden />
      </IconButton>
      <IconButton label={t("assets.import")} onClick={onImport}>
        <Upload size={16} aria-hidden />
      </IconButton>
      {menu && (
        <PopupMenu
          label={t("assets.new")}
          x={menu.x}
          y={menu.y}
          groups={[
            [
              {
                id: "scene",
                label: t("assets.newItem.scene"),
                run: () => sceneTemplates.open(),
                disabled: timeline.model === undefined,
              },
              {
                id: "color",
                label: t("assets.newItem.color"),
                run: () => timeline.addColorClip(),
                // A colour is a clip, not a resource: it needs a timeline to go on.
                disabled: timeline.model === undefined,
              },
              {
                id: "sound",
                label: t("assets.newItem.sound"),
                run: () => timeline.createSound(),
              },
            ],
          ]}
          onClose={close}
        />
      )}
    </>
  );
}

/** Files on their way in, or read again: how far that is, and a way to stop it. */
function ImportStrip() {
  const { media, projectFolders: folders } = useWorkbench();
  const { t } = useTranslation();
  const importing = useSyncExternalStore(media.subscribe, media.getProgress);
  const copying = useSyncExternalStore(media.subscribe, media.getCopying);
  const progress = useSyncExternalStore(
    folders?.subscribeProgress ?? noSubscription,
    folders?.getProgress ?? noProgress,
  );
  const [reading] = progress.reading;
  const stop = importing?.stop ?? copying?.stop;
  const name = copying?.name ?? importing?.name ?? reading?.path;
  if (name === undefined) return null;
  const percent = copying?.percent ?? (importing ? undefined : reading?.percent);
  const { done = 0, total = 1 } = importing ?? {};
  const share = importing ? (done + (percent ?? 0) / 100) / total : (percent ?? 0) / 100;
  const says =
    importing || copying
      ? t(copying?.stage === "checking" ? "assetPanel.checking" : "assetPanel.importing")
      : t("assetPanel.reading");
  return (
    <div className={styles.strip} role="status">
      <span className={styles.stripText} title={name}>
        {says}
        {total > 1 && ` ${done + 1}/${total}`} · {name}
      </span>
      {stop && (
        <IconButton size="small" label={t("folder.copy.stop")} onClick={stop}>
          <X size={12} aria-hidden />
        </IconButton>
      )}
      <Progress
        className={styles.bar}
        label={says}
        value={share}
        {...(percent !== undefined && { amount: `${percent}%` })}
      />
    </div>
  );
}
