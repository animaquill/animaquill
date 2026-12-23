import { AudioWaveform, Film, Plus, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { NO_PROGRESS } from "../folder/assets.ts";
import { ProjectIcon } from "../resources/ProjectIcon.tsx";
import { ResourceBrowser } from "../resources/ResourceBrowser.tsx";
import {
  ASSETS_TAB_TYPES,
  PROJECT_TYPES,
  projectResources,
  type ProjectItem,
} from "../resources/project-resources.ts";
import { resourceTypeName } from "../resources/type-names.ts";
import type { Resource } from "../resources/resources.ts";
import { useNotice } from "../resources/notice.ts";
import { formatTimecode, type FrameRate } from "../timeline/frames.ts";
import { mediaDrag } from "../timeline/media-drag.ts";
import styles from "./AssetsPanel.module.css";

/** What a drag from this list carries. */
export const ASSET_DRAG_TYPE = "application/x-animaquill-asset";
export const SCENE_DRAG_TYPE = "application/x-animaquill-scene";
export const SOUND_DRAG_TYPE = "application/x-animaquill-sound";
/** Along with an asset: only its picture, or only its sound, as "video" or "audio". */
export const ASSET_PART_DRAG_TYPE = "application/x-animaquill-asset-part";

/** The two halves of a video with sound, which can go on the timeline one without the other. */
const HALVES = ["video", "audio"] as const;
type Half = (typeof HALVES)[number];

/** Whether a resource is a video with sound, whose picture and sound can go on their own. */
const hasHalves = (item: ProjectItem): boolean =>
  item.kind === "asset" && item.asset.kind === "video" && item.asset.info?.hasAudio === true;

const DRAG_TYPES: Readonly<Record<ProjectItem["kind"], string>> = {
  asset: ASSET_DRAG_TYPE,
  scene: SCENE_DRAG_TYPE,
  sound: SOUND_DRAG_TYPE,
};

/** A moment as people read it, without the frame when it is on a whole second: 0:12. */
function shortTimecode(frame: number, rate: FrameRate | undefined): string {
  if (!rate) return "";
  const full = formatTimecode(frame, rate);
  return frame % rate.nominal === 0 ? full.replace(/\/\d+$/, "") : full;
}

/** Whether a resource of the project can go onto the timeline: fonts are used by captions and scenes. */
export const canDragProjectItem = (item: ProjectItem): boolean =>
  !(item.kind === "asset" && item.asset.kind === "font");

/** What a drag of a resource of the project carries, from any tab that lists them. */
export function startProjectItemDrag(item: ProjectItem, event: DragEvent<HTMLElement>): void {
  event.dataTransfer.setData(DRAG_TYPES[item.kind], item.id);
  event.dataTransfer.effectAllowed = "copy";
  mediaDrag.start({ kind: item.kind, id: item.id });
}

/** What a drag of only the picture or only the sound of a video carries. */
function startHalfDrag(item: ProjectItem, half: Half, event: DragEvent<HTMLElement>): void {
  // The card under it would carry all of it.
  event.stopPropagation();
  event.dataTransfer.setData(ASSET_DRAG_TYPE, item.id);
  event.dataTransfer.setData(ASSET_PART_DRAG_TYPE, half);
  event.dataTransfer.effectAllowed = "copy";
  mediaDrag.start({ kind: "asset", id: item.id, only: half });
}

const noSubscription = () => () => {};
const noProgress = () => NO_PROGRESS;

/**
 * The assets of the project to find and use: videos, pictures, sounds, fonts, scenes and sounds
 * made by code, dragged onto the timeline or put there with a click, at the playhead, see
 * `TimelineEditor.addAsset`. Bringing files in happens here too; looking after them happens in the
 * explorer.
 */
export function AssetsPanel() {
  const workbench = useWorkbench();
  const { media, timeline, resourceHabits: habits, assetsTab } = workbench;
  const { t } = useTranslation();
  const { store } = useSession();
  const project = useProject(store);
  const { selected, revealed } = useSyncExternalStore(assetsTab.subscribe, assetsTab.getSnapshot);
  const importing = useSyncExternalStore(media.subscribe, media.getImporting);
  const copying = useSyncExternalStore(media.subscribe, media.getCopying);
  const folders = workbench.projectFolders;
  const inFolder = useSyncExternalStore(
    folders?.subscribe ?? noSubscription,
    () => folders?.getSnapshot().open !== undefined,
  );
  const progress = useSyncExternalStore(
    folders?.subscribeProgress ?? noSubscription,
    folders?.getProgress ?? noProgress,
  );
  const [reading] = progress.reading;
  const [over, setOver] = useState(false);
  const [newMenu, setNewMenu] = useState<{ readonly x: number; readonly y: number }>();
  const newButton = useRef<HTMLButtonElement>(null);
  const [notice, say] = useNotice();
  const resources = useMemo(
    () =>
      project
        ? projectResources(project, project.manifest.id).filter(({ type }) =>
            ASSETS_TAB_TYPES.has(type),
          )
        : [],
    [project],
  );

  // What `,` and `.` put on the timeline, as Premiere's source does: what is chosen here, also from
  // elsewhere. It goes with the tab: closed, nothing is.
  const chosen = resources.find(({ id }) => id === selected)?.data;
  const chosenKind = chosen && canDragProjectItem(chosen) ? chosen.kind : undefined;
  const chosenId = chosen?.id;
  useEffect(() => {
    if (chosenKind === undefined || chosenId === undefined) return;
    timeline.chooseMedia({ kind: chosenKind, id: chosenId });
    return () => timeline.chooseMedia(undefined);
  }, [timeline, chosenKind, chosenId]);

  const unavailable = ({ data }: Resource<ProjectItem>) =>
    canDragProjectItem(data) ? undefined : { reason: t("assetPanel.why.font"), draggable: false };

  /** A click puts it at the playhead, and says where it went, or why it did not. */
  const addToTimeline = (resource: Resource<ProjectItem>, only?: Half) => {
    const { data } = resource;
    const added = timeline.addMedia({ kind: data.kind, id: data.id, ...(only && { only }) });
    if (!added) {
      say(resource.id, t("assetPanel.failed"), undefined, true);
      return;
    }
    habits.used(resource.id);
    const where = t("assetPanel.added", {
      tracks: added.tracks
        .map(({ kind, number, name }) => name ?? t(`timeline.track.${kind}`, { number }))
        .join("、"),
      start: shortTimecode(added.frame, timeline.model?.rate),
    });
    say(resource.id, `${resource.name}${where}`, `✓ ${where}`);
  };

  /**
   * The picture and the sound of a video on their own, as Premiere has them under its source
   * monitor: dragged from there, or a click puts one at the playhead. The menu has the same.
   */
  const halvesOf = (resource: Resource<ProjectItem>) =>
    hasHalves(resource.data) && (
      <>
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
              onDragStart={(event) => startHalfDrag(resource.data, half, event)}
              onClick={(event) => {
                event.stopPropagation();
                addToTimeline(resource, half);
              }}
            >
              <Icon size={14} />
            </span>
          );
        })}
      </>
    );

  const menuOf = (resource: Resource<ProjectItem>): readonly (readonly MenuItem[])[] => [
    ...(hasHalves(resource.data)
      ? [
          HALVES.map((half) => ({
            id: `only-${half}`,
            label: t(`assetPanel.placeOnly.${half}`),
            run: () => addToTimeline(resource, half),
          })),
        ]
      : []),
    [
      {
        id: "reveal",
        label: t("resources.reveal"),
        disabled: !workbench.canRevealResource(resource.id),
        run: () => workbench.revealResource(resource.id),
      },
    ],
  ];

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  // On entering too: the browser goes by the last of the two, and the element under the pointer
  // changes as the panel shows that it takes them.
  const takeFiles = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setOver(true);
  };

  return (
    <div
      className={over ? styles.dropping : styles.panel}
      onDragEnter={takeFiles}
      onDragOver={takeFiles}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        void workbench.importDropped(event.dataTransfer);
      }}
    >
      <div className={styles.toolbar}>
        <button
          type="button"
          className={styles.tool}
          onClick={() => void workbench.pickFiles()}
          aria-label={t("assets.import")}
          title={t("assets.import")}
        >
          <Upload size={14} />
          <span className={styles.label}>{t("assets.import")}</span>
        </button>
        <button
          ref={newButton}
          type="button"
          className={styles.tool}
          aria-label={t("assets.new")}
          title={t("assets.new")}
          aria-haspopup="menu"
          aria-expanded={newMenu !== undefined}
          onClick={(event) => {
            // Under the button, on a layer of its own: the tab is narrow and cuts off what is in it.
            const box = event.currentTarget.getBoundingClientRect();
            setNewMenu(newMenu ? undefined : { x: box.left, y: box.bottom + 4 });
          }}
        >
          <Plus size={14} aria-hidden />
          <span className={styles.label}>{t("assets.new")}</span>
        </button>
        {newMenu && (
          <PopupMenu
            label={t("assets.new")}
            x={newMenu.x}
            y={newMenu.y}
            groups={[
              [
                {
                  id: "scene",
                  label: t("assets.newItem.scene"),
                  run: () => timeline.createScene(),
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
            onClose={() => {
              setNewMenu(undefined);
              newButton.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {importing > 0 && !copying && (
          <span role="status">{t("assets.importing", { count: importing })}</span>
        )}
        {reading && (
          <span
            role="status"
            title={progress.reading.map(({ path, percent }) => `${path} ${percent}%`).join("\n")}
          >
            {progress.checked && t("folder.checking.progress", progress.checked)}{" "}
            {t("folder.checking.reading", {
              path: reading.path,
              percent: reading.percent,
              interpolation: { escapeValue: false },
            })}
          </span>
        )}
        {copying && (
          <span role="status">
            {t(`folder.copy.${copying.stage}`, { name: copying.name, percent: copying.percent })}
            <button type="button" className={styles.tool} onClick={copying.stop}>
              {t("folder.copy.stop")}
            </button>
          </span>
        )}
      </div>
      <div className={styles.browser}>
        <ResourceBrowser<ProjectItem>
          tab="assets"
          label={t("panel.assets.title")}
          searchLabel={t("assetPanel.search")}
          resources={resources}
          types={PROJECT_TYPES}
          defaultGrouping="type"
          typeName={(type) => resourceTypeName(t, type)}
          empty={t(inFolder ? "assets.emptyFolder" : "assets.empty")}
          unavailable={unavailable}
          Icon={ProjectIcon}
          onActivate={(resource) => addToTimeline(resource)}
          onSelect={({ id }) => assetsTab.select(id)}
          selected={selected}
          revealed={revealed}
          onPicture={halvesOf}
          menu={menuOf}
          notice={notice}
          onDragStart={(resource, event) => startProjectItemDrag(resource.data, event)}
          onDragEnd={(resource, dropped) => {
            if (dropped) habits.used(resource.id);
          }}
        />
      </div>
    </div>
  );
}
