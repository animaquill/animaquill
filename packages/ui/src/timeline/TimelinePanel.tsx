import {
  BetweenVerticalStart,
  Eye,
  EyeOff,
  FoldHorizontal,
  Link,
  ListChecks,
  Lock,
  LockOpen,
  Magnet,
  MousePointer2,
  Plus,
  Replace,
  Scissors,
  SquareSplitHorizontal,
  Unlink,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { effectsOf, textContentOf } from "@animaquill/core";
import { mediaOfTrack } from "@animaquill/schema";
import { useTranslation } from "react-i18next";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { Tip } from "../app/Tip.tsx";
import { useWorkbench, useSession } from "../app/context.ts";
import { KeyList } from "../keyframes/KeyList.tsx";
import { InterpBubble, useKeyPopups } from "../keyframes/KeyPopups.tsx";
import { LaneRows } from "../keyframes/LaneRows.tsx";
import { LanePainter, paintMarquee, paintSnapLine } from "../keyframes/paint.ts";
import {
  ASSET_DRAG_TYPE,
  ASSET_PART_DRAG_TYPE,
  SCENE_DRAG_TYPE,
  SOUND_DRAG_TYPE,
} from "../panels/AssetsPanel.tsx";
import { RULER_HEIGHT, type TimelineEditor, type VisibleClip } from "./editor.ts";
import { formatTimecode, frameAt } from "./frames.ts";
import type { Pointer } from "./gestures.ts";
import { signedFrames, type ClipBox, type Row, type TimelineModel } from "./model.ts";
import { TimelinePainter } from "./paint.ts";
import { effectName } from "../resources/effects.ts";
import { EFFECT_NAMES_SEPARATOR, effectBandOf } from "./effect-band.ts";
import { mediaDrag } from "./media-drag.ts";
import { EFFECT_DRAG_TYPE, effectDrag } from "./effect-drag.ts";
import { mediaOfEffect } from "./effect-place.ts";
import { TRANSITION_DRAG_TYPE, transitionDrag } from "./transition-drag.ts";
import { TEMPLATE_DRAG_TYPE, SOUND_TEMPLATE_DRAG_TYPE } from "../templates/template-drag.ts";
import { transitionName } from "./transition-names.ts";
import { pointerOf, useStage } from "./stage.ts";
import { ToolButton } from "./ToolButton.tsx";
import { FollowControl } from "./FollowControl.tsx";
import { nameOfTrack, useTrackName } from "../mixer/names.ts";
import { MarkerBubble, MarkerList, SectionBand, useShowsSections } from "./MarkersAndSections.tsx";
import { holds } from "../workbench/hands.ts";
import styles from "./TimelinePanel.module.css";
import { ZoomBar } from "./ZoomBar.tsx";
import { formatCombo } from "../workbench/keys.ts";
import { ClipNameBox } from "./ClipNameBox.tsx";
import { TimeBox } from "./TimeBox.tsx";
import { TrimTools } from "./TrimTools.tsx";
import {
  clipMenu,
  emptyMenu,
  joinMenu,
  markerMenu,
  rulerMenu,
  trackMenu,
  transitionMenu,
  type MenuGroups,
  type MenuSite,
} from "./menus.ts";
import { aiMarkOf } from "../workbench/ai-words.ts";
import { AiAwaySigns } from "./AiAwaySigns.tsx";
import { ClipColorBubble } from "../color/ClipColor.tsx";
import { clipName } from "../properties/names.ts";
import { useStageMenu, withAi } from "../workbench/ai-menu.ts";
import { paintVoice } from "../voice/paint.ts";
import { takeTime } from "../voice/time.ts";
import { ReadinessBar } from "./ReadinessBar.tsx";
import { stretchAt } from "./readiness-place.ts";
import { MoreTools } from "./MoreTools.tsx";
import { SpeedTools } from "./SpeedTools.tsx";
import { formatSpeed, isFrozen, isReversed, speedMark, speedOf } from "./speed.ts";
import { typesOnEnter } from "../text/enter.ts";
import { TEXT_DRAG_TYPE } from "../text/text-drag.ts";

/** The list for screen readers follows the view a moment later, not with every frame of a drag. */
const CLIP_LIST_DELAY_MS = 80;
const CLIP_LIST_LIMIT = 200;
/** How far a track header has to move before it counts as dragged. */
const TRACK_DRAG_REACH = 5;
const TRACK_LONG_PRESS_MS = 400;

interface PopupState {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly groups: MenuGroups;
}

type ShowMenu = (popup: PopupState) => void;

function useEditorView<T>(editor: TimelineEditor, read: () => T): T {
  return useSyncExternalStore(editor.subscribeView, read);
}

const onOneLine = (text: string): string => text.replaceAll(/\s+/gu, " ").trim();

/** What a clip says on the timeline: what it is called, and what a sound made by code is up to. */
function useClipLabel() {
  const { t } = useTranslation();
  const { sounds } = useWorkbench();
  const { store } = useSession();
  // What a sound is up to shows on its clip, and that comes from elsewhere than the timeline.
  useSyncExternalStore(sounds.subscribe, sounds.getVersion);
  return ({ clip }: ClipBox) => {
    const name = clipName(t, store?.getState(), clip);
    const sound = sounds.stateOf(clip);
    return !sound || sound.state === "ready"
      ? name
      : t("sound.clip", { name, state: t(`sound.state.${sound.state}`) });
  };
}

function Toolbar({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { tool, snapping, overwriting, inserting, multiSelecting, headerWidth } =
    useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const zoom = useEditorView(editor, () => editor.zoomLevel);
  const canSplit = useEditorView(editor, () => editor.canSplit);
  const linkAction = useEditorView(editor, () => editor.linkAction);
  // The chain shows what the selection is: broken only while it can be linked. Greyed out it stays
  // whole, which does not read as something taken apart.
  const apart = linkAction === "linkSound" || linkAction === "link";

  return (
    <div className={styles.toolbarArea}>
      <div className={styles.toolbar} role="toolbar" aria-label={t("timeline.toolbar")}>
        {/* The tools start where the timeline starts. */}
        <div className={styles.cornerTime} style={{ width: headerWidth }}>
          <TimeBox editor={editor} />
        </div>
        <div className={styles.middle}>
          <div className={styles.zone} role="group" aria-label={t("timeline.zone.tools")}>
            <ToolButton
              name={t("timeline.action.toolSelect")}
              usage={t("timeline.help.toolSelect")}
              action="toolSelect"
              icon={MousePointer2}
              pressed={tool === "select"}
              onClick={() => editor.setTool("select")}
            />
            <ToolButton
              name={t("timeline.action.toolRazor")}
              usage={t("timeline.help.toolRazor")}
              action="toolRazor"
              icon={Scissors}
              pressed={tool === "razor"}
              onClick={() => editor.setTool("razor")}
            />
            <TrimTools editor={editor} />
          </div>
          <div className={styles.zone} role="group" aria-label={t("timeline.zone.switches")}>
            <ToolButton
              name={t("timeline.snapping")}
              usage={t("timeline.help.snapping")}
              action="toggleSnapping"
              icon={Magnet}
              pressed={snapping}
              isSwitch
              onClick={() => editor.toggleSnapping()}
            />
            <ToolButton
              name={t("timeline.overwriting")}
              usage={t("timeline.help.overwriting")}
              action="toggleOverwriting"
              fold={5}
              icon={Replace}
              pressed={overwriting}
              isSwitch
              onClick={() => editor.toggleOverwriting()}
            />
            <ToolButton
              name={t("timeline.inserting")}
              usage={t("timeline.help.inserting")}
              action="toggleInserting"
              fold={4}
              icon={BetweenVerticalStart}
              pressed={inserting}
              isSwitch
              onClick={() => editor.toggleInserting()}
            />
            <ToolButton
              name={t("timeline.multiSelecting")}
              usage={t("timeline.help.multiSelecting")}
              action="toggleMultiSelecting"
              fold={1}
              icon={ListChecks}
              pressed={multiSelecting}
              isSwitch
              onClick={() => editor.toggleMultiSelecting()}
            />
          </div>
          <div className={styles.zone} role="group" aria-label={t("timeline.zone.actions")}>
            <ToolButton
              name={t("timeline.splitButton")}
              usage={t("timeline.help.split")}
              action="split"
              icon={SquareSplitHorizontal}
              unavailable={!canSplit}
              onUnavailable={() => editor.splitAtPlayhead()}
              onClick={() => editor.splitAtPlayhead()}
            />
            <ToolButton
              name={t(linkAction ? `timeline.${linkAction}` : "timeline.action.toggleLink")}
              usage=""
              action="toggleLink"
              fold={6}
              icon={apart ? Unlink : Link}
              unavailable={linkAction === undefined}
              onClick={() => editor.toggleLink()}
            />
          </div>
          <SpeedTools editor={editor} />
          <MoreTools editor={editor} />
        </div>
        <div className={styles.zoneEnd} role="group" aria-label={t("timeline.zone.zoom")}>
          <FollowControl timeline={editor} />
          <ToolButton
            name={t("timeline.action.zoomOut")}
            usage={t("timeline.help.zoomOut")}
            action="zoomOut"
            fold={7}
            icon={ZoomOut}
            onClick={() => editor.zoomOut()}
          />
          <Tip name={t("timeline.zoom")} usage={t("timeline.help.zoom")}>
            <input
              className={styles.zoom}
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={zoom}
              aria-label={t("timeline.zoom")}
              onChange={(event) => editor.setZoomLevel(Number(event.target.value))}
              // After the mouse lets go, the arrow keys should go back to moving the playhead.
              onPointerUp={(event) => event.currentTarget.blur()}
            />
          </Tip>
          <ToolButton
            name={t("timeline.action.zoomIn")}
            usage={t("timeline.help.zoomIn")}
            action="zoomIn"
            fold={7}
            icon={ZoomIn}
            onClick={() => editor.zoomIn()}
          />
          <ToolButton
            name={t("timeline.action.zoomToFit")}
            usage={t("timeline.help.zoomToFit")}
            action="zoomToFit"
            icon={FoldHorizontal}
            onClick={() => editor.zoomToFit()}
          />
        </div>
      </div>
    </div>
  );
}

function TrackName({ name, onDone }: { name: string; onDone: (next: string | undefined) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => input.current?.select(), []);

  return (
    <input
      ref={input}
      className={styles.headerInput}
      aria-label={t("timeline.trackName")}
      defaultValue={name}
      spellCheck={false}
      autoFocus
      onBlur={(event) => onDone(event.target.value.trim() || undefined)}
      onKeyDown={(event) => {
        // During composition Enter belongs to the input method.
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          // Only this box should react, not the panel around it.
          event.stopPropagation();
          onDone(undefined);
        }
      }}
    />
  );
}

interface Reorder {
  readonly from: number;
  lastY: number;
  readonly listTop: number;
  active: boolean;
  readonly touch: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}

function TrackHeader({
  editor,
  row,
  showMenu,
  onReorder,
}: {
  editor: TimelineEditor;
  row: Row;
  showMenu: ShowMenu;
  onReorder: (line: number | undefined) => void;
}) {
  const { t } = useTranslation();
  const nameOf = useTrackName();
  const reorder = useRef<Reorder | undefined>(undefined);
  const workbench = useWorkbench();
  const { input, dialogs } = workbench;
  const [renaming, setRenaming] = useState(false);
  const name = nameOf(row);
  const { track } = row;
  const sound = track.kind === "audio";
  const off = sound ? track.muted === true : track.hidden === true;
  const toggle = sound ? { muted: !off } : { hidden: !off };
  const offLabel = sound ? "timeline.mute" : "timeline.hide";
  const offUsage = sound ? "timeline.help.mute" : "timeline.help.hide";
  const OnIcon = sound ? Volume2 : Eye;
  const OffIcon = off ? (sound ? VolumeX : EyeOff) : OnIcon;
  const { track: selectedTrack } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  // An effect of sound dragged here goes on the whole track.
  const [effectOver, setEffectOver] = useState(false);
  const takesEffect = () => {
    const type = effectDrag.current();
    return (
      sound &&
      !row.gone &&
      track.locked !== true &&
      type !== undefined &&
      mediaOfEffect(type) === "sound"
    );
  };
  const onEffectOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes(EFFECT_DRAG_TYPE)) return;
    event.stopPropagation();
    if (!takesEffect()) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setEffectOver(true);
  };

  const laneOf = (event: PointerEvent<HTMLDivElement>) =>
    event.clientY - reorder.current!.listTop + editor.scrollY;

  /**
   * The mouse drags a track right away. A finger scrolls through the tracks, as it does everywhere
   * else, and picks one up with a long press.
   */
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.button !== 0 || row.gone || renaming || target.closest("button")) return;
    const element = event.currentTarget;
    const list = element.parentElement?.parentElement?.getBoundingClientRect();
    const touch = input.isTouch(event.pointerType);
    const state: Reorder = {
      from: event.clientY,
      lastY: event.clientY,
      listTop: list?.top ?? 0,
      active: false,
      touch,
      timer: undefined,
    };
    reorder.current = state;
    if (touch) {
      state.timer = setTimeout(() => {
        state.active = true;
        onReorder(editor.trackDrop(row.id, state.lastY - state.listTop + editor.scrollY).line);
      }, TRACK_LONG_PRESS_MS);
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = reorder.current;
    if (!state) return;
    const moved = Math.abs(event.clientY - state.from);
    if (!state.active && state.touch) {
      if (moved >= TRACK_DRAG_REACH) clearTimeout(state.timer);
      if (moved >= TRACK_DRAG_REACH || state.timer === undefined) {
        editor.setScroll(editor.scrollX, editor.scrollY - (event.clientY - state.lastY));
      }
    } else if (!state.active && moved >= TRACK_DRAG_REACH) {
      // Only now: from here on all events go to the header, also the double click on its name.
      event.currentTarget.setPointerCapture(event.pointerId);
      state.active = true;
    }
    state.lastY = event.clientY;
    if (state.active) onReorder(editor.trackDrop(row.id, laneOf(event)).line);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const state = reorder.current;
    if (!state) return;
    clearTimeout(state.timer);
    if (state.active) editor.moveTrack(row.id, editor.trackDrop(row.id, laneOf(event)).index);
    // A click on a track of sound is about the track: its volume and pan. On one of captions, how
    // all of them look.
    else if (sound || row.track.kind === "caption") editor.selectTrack(row.id);
    reorder.current = undefined;
    onReorder(undefined);
  };

  const stopReordering = () => {
    clearTimeout(reorder.current?.timer);
    reorder.current = undefined;
    onReorder(undefined);
  };

  /** What is on the track goes with it, which people say yes to first; an empty one just goes. */
  const remove = async () => {
    const count = row.clips.length;
    if (count > 0) {
      const sure = await dialogs.confirm({
        title: t("timeline.removeTrackConfirm", { track: name, count }),
        message: "",
        confirm: t("timeline.removeTrackConfirmButton"),
        danger: true,
      });
      if (!sure) return;
    }
    editor.removeTrack(row.id);
  };

  const finishRenaming = (next: string | undefined) => {
    setRenaming(false);
    if (next !== undefined && next !== name) editor.updateTrack(row.id, { name: next });
  };

  return (
    <div
      className={styles.header}
      style={{ height: row.height }}
      {...holds("track", row.id)}
      data-selected={(sound && selectedTrack === row.id) || undefined}
      data-effect-drop={effectOver || undefined}
      onDragEnter={onEffectOver}
      onDragOver={onEffectOver}
      onDragLeave={() => setEffectOver(false)}
      onDrop={(event) => {
        const type = effectDrag.current();
        setEffectOver(false);
        if (!event.dataTransfer.types.includes(EFFECT_DRAG_TYPE) || type === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        const takes = takesEffect();
        effectDrag.end();
        if (takes) editor.attachEffectTo(row.id, type);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={stopReordering}
      onContextMenu={(event) => {
        event.preventDefault();
        if (row.gone) return;
        showMenu({
          x: event.clientX,
          y: event.clientY,
          label: name,
          groups: withAi(
            workbench,
            { kind: "track", id: row.id },
            trackMenu({ editor, t }, row, {
              rename: () => setRenaming(true),
              remove: () => void remove(),
            }),
          ),
        });
      }}
    >
      {renaming ? (
        <TrackName name={name} onDone={finishRenaming} />
      ) : (
        <span
          className={styles.headerName}
          title={name}
          onDoubleClick={row.gone ? undefined : () => setRenaming(true)}
        >
          {name}
        </span>
      )}
      {!row.gone && (
        <>
          <Tip name={t("timeline.lock", { track: name })} usage={t("timeline.help.lock")}>
            <button
              type="button"
              className={styles.headerButton}
              aria-pressed={track.locked === true}
              aria-label={t("timeline.lock", { track: name })}
              onClick={() => editor.updateTrack(row.id, { locked: track.locked !== true })}
            >
              {track.locked ? <Lock size={14} /> : <LockOpen size={14} />}
            </button>
          </Tip>
          <Tip name={t(offLabel, { track: name })} usage={t(offUsage)}>
            <button
              type="button"
              className={`${styles.headerButton} ${sound ? styles.muteButton : ""}`}
              aria-pressed={off}
              aria-label={t(offLabel, { track: name })}
              onClick={() => editor.updateTrack(row.id, toggle)}
            >
              <OffIcon size={14} />
            </button>
          </Tip>
          {track.kind === "audio" && (
            <Tip name={t("timeline.solo", { track: name })} usage={t("timeline.help.solo")}>
              <button
                type="button"
                className={`${styles.headerButton} ${styles.soloButton}`}
                aria-pressed={track.solo === true}
                aria-label={t("timeline.solo", { track: name })}
                onClick={() => editor.updateTrack(row.id, { solo: track.solo !== true })}
              >
                S
              </button>
            </Tip>
          )}
        </>
      )}
    </div>
  );
}

function TrackHeaders({
  editor,
  model,
  showMenu,
}: {
  editor: TimelineEditor;
  model: TimelineModel;
  showMenu: ShowMenu;
}) {
  const { t } = useTranslation();
  const { keyframes } = useWorkbench();
  const { headerWidth } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const list = useRef<HTMLDivElement>(null);
  const [dropLine, setDropLine] = useState<number>();
  const resizing = useRef<{ from: number; width: number } | undefined>(undefined);

  useLayoutEffect(() => {
    const follow = () => {
      if (list.current) list.current.style.transform = `translateY(${-editor.scrollY}px)`;
    };
    follow();
    return editor.subscribeView(follow);
  }, [editor]);

  const trackItems: readonly MenuItem[] = (["video", "audio", "caption"] as const).map((kind) => ({
    id: kind,
    label: t(`timeline.newTrack.${kind}`),
    run: () => editor.addTrack(kind),
  }));

  const withSections = useShowsSections(editor);

  return (
    <div className={styles.headers} style={{ width: headerWidth }}>
      <div
        className={styles.headerDivider}
        role="separator"
        aria-orientation="vertical"
        aria-label={t("timeline.resizeHeaders")}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          resizing.current = { from: event.clientX, width: headerWidth };
        }}
        onPointerMove={(event) => {
          const start = resizing.current;
          if (start) editor.setHeaderWidth(start.width + event.clientX - start.from);
        }}
        onPointerUp={() => {
          resizing.current = undefined;
          editor.saveHeaderWidth();
        }}
        onPointerCancel={() => {
          resizing.current = undefined;
        }}
      />
      {withSections && <div className={styles.sectionCorner} />}
      <div className={styles.corner} style={{ height: RULER_HEIGHT }}>
        <ToolButton
          name={t("timeline.addTrack")}
          usage={t("timeline.help.addTrack")}
          icon={Plus}
          text={t("timeline.addTrack")}
          onClick={(event) => {
            const { left, bottom } = event.currentTarget.getBoundingClientRect();
            showMenu({
              x: left,
              y: bottom + 4,
              label: t("timeline.addTrack"),
              groups: [trackItems],
            });
          }}
        />
      </div>
      <div
        className={styles.headerList}
        // Focus scrolls a list that only moves by its transform: the view goes there instead.
        onScroll={(event) => {
          const by = event.currentTarget.scrollTop;
          if (by === 0) return;
          event.currentTarget.scrollTop = 0;
          editor.setScroll(editor.scrollX, editor.scrollY + by);
        }}
      >
        <div ref={list}>
          {model.rows.map((row) => (
            <Fragment key={row.id}>
              <TrackHeader editor={editor} row={row} showMenu={showMenu} onReorder={setDropLine} />
              {row.below > 0 && <div style={{ height: row.below }} />}
            </Fragment>
          ))}
          <LaneRows area={keyframes.inTimeline} />
          {dropLine !== undefined && <div className={styles.dropLine} style={{ top: dropLine }} />}
          <BesideTags editor={editor} model={model} />
        </div>
      </div>
    </div>
  );
}

/**
 * Where a drag onto other clips would make new tracks, on the line between the rows the canvas
 * shows them on. The canvas says it all already, so this is not for screen readers.
 */
function BesideTags({ editor, model }: { editor: TimelineEditor; model: TimelineModel }) {
  const { t } = useTranslation();
  const besides = useEditorView(editor, () => editor.preview?.besides);
  return besides?.map(({ key, row: id, side }) => {
    const row = model.rows.find((each) => each.id === id);
    if (!row) return null;
    const top = side === "above" ? row.top : row.top + row.height + row.below;
    return (
      <Fragment key={key}>
        <div className={styles.besideLine} style={{ top }} aria-hidden />
        <div
          className={styles.newTrackTag}
          style={{ top }}
          aria-hidden
          data-beside={side}
          data-first={top === 0 || undefined}
        >
          {t("timeline.newTrackTag")}
        </div>
      </Fragment>
    );
  });
}

/** What is on the canvas, for those who cannot see it. */
/**
 * Says where what is dragged here from elsewhere would land, as the canvas shows it: the track of
 * its first clip, or the new one it would make, when it starts, and what it would overwrite.
 */
function DropStatus({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const trackNameOf = useTrackName();
  const preview = useEditorView(editor, () => editor.preview);
  const model = editor.model;
  const first = preview?.adding?.[0];
  // Clips that people drag say where they go only when that is on a new track.
  const moved = [...(preview?.clips?.values() ?? [])].find(({ beside }) => beside !== undefined);
  const besideOf = (key: string | undefined) => {
    const beside = preview?.besides?.find((each) => each.key === key);
    const row = beside && model?.rows.find(({ id }) => id === beside.row);
    if (!beside || !row) return undefined;
    const side = t(`timeline.side.${beside.side}`);
    return t("timeline.newTrackBeside", { track: trackNameOf(row), side });
  };
  let text = "";
  if (model && first) {
    const row = model.rows.find(({ id }) => id === first.row);
    const others = model.rows.filter(({ track, gone }) => track.kind === first.kind && !gone);
    const newTrack = t(`timeline.track.${first.kind}`, { number: others.length + 1 });
    const track =
      besideOf(first.beside) ??
      (row ? trackNameOf(row) : t("timeline.dropNewTrack", { track: newTrack }));
    const start = formatTimecode(Math.round(first.start * model.rate.fps), model.rate);
    const covered = preview?.covered?.length ?? 0;
    text = t("timeline.dropAt", { track, start });
    if (covered > 0) text += t("timeline.dropOver", { count: covered });
  } else if (model && moved) {
    const track = besideOf(moved.beside) ?? "";
    const start = formatTimecode(Math.round(moved.start * model.rate.fps), model.rate);
    text = t("timeline.dropAt", { track, start });
  }
  const shows = text !== "";
  return (
    <p className={styles.dropStatus} role="status" data-drop={shows ? "" : undefined}>
      {text}
    </p>
  );
}

/**
 * The in and the out, which the canvas draws on the ruler, for screen readers and for finding them:
 * where they are and at which frame, and nothing that shows.
 */
function MarkList({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { marks, model } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  // Text, so that it stays the same while nothing moves.
  const places = useEditorView(editor, () => {
    const span = editor.markedSpan;
    return span ? `${editor.xAt(span.from)} ${editor.xAt(span.to)}` : "";
  });
  if (!model || places === "") return null;
  const [left = 0, right = 0] = places.split(" ").map(Number);
  const ends = [
    { end: "in", frame: marks.in, x: left },
    { end: "out", frame: marks.out, x: right },
  ] as const;
  return ends.map(({ end, frame, x }) =>
    frame === undefined ? null : (
      <div
        key={end}
        className={styles.mark}
        style={{ transform: `translateX(${x}px)`, height: RULER_HEIGHT }}
        role="slider"
        aria-label={t(end === "in" ? "timeline.inPoint" : "timeline.outPoint")}
        aria-valuemin={0}
        aria-valuemax={Math.round(model.duration * model.rate.fps)}
        aria-valuenow={frame}
        aria-valuetext={formatTimecode(frame, model.rate)}
        aria-orientation="horizontal"
        tabIndex={-1}
      />
    ),
  );
}

/** What several things say about one clip, their descriptions one after the other. */
function saying(
  ...marks: readonly ({ readonly "aria-description"?: string } | undefined)[]
): Record<string, unknown> {
  const words = marks.flatMap((mark) => mark?.["aria-description"] || []);
  return {
    ...Object.assign({}, ...marks),
    ...(words.length > 0 && { "aria-description": words.join("；") }),
  } as Record<string, unknown>;
}

/** How fast a clip goes, in words for those who do not see its name. */
function speedText(clip: ClipBox["clip"]): readonly string[] {
  const speed = speedOf(clip);
  return speed === undefined || speed === 0 || speed === 1 ? [] : [formatSpeed(speed)];
}

function ClipList({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  /** What the band of a clip with effects says, as the canvas shows it. */
  const effectsMark = (box: ClipBox) => {
    const count = effectsOf(box.clip).length;
    const band = effectBandOf(box.clip);
    if (count === 0 || !band) return {};
    const names = band.types.map((type) => effectName(t, type)).join(EFFECT_NAMES_SEPARATOR);
    const seconds = (value: number) => Number(value.toFixed(3));
    return {
      "data-effects": count,
      "data-effect-band": band.spans
        .map(([from, to]) => `${seconds(from)}-${seconds(to)}`)
        .join(" "),
      ...(band.off ? { "data-effects-off": "" } : {}),
      "aria-description": t("effect.mark", { names }),
    };
  };
  /** Whether a clip is linked, and how many frames it is out of step, as its name shows. */
  const syncMark = (box: ClipBox) => {
    const sync = model?.outOfSync.get(box.id);
    const link = box.clip.link;
    const linked = link !== undefined && (model?.links.get(link)?.length ?? 0) > 1;
    return {
      ...(linked && { "data-linked": "" }),
      ...(sync && {
        "data-out-of-sync": sync.frames,
        "aria-description": t("timeline.outOfSync", { frames: signedFrames(sync) }),
      }),
    };
  };
  const labelOf = useClipLabel();
  const trackNameOf = useTrackName();
  const [clips, setClips] = useState<readonly VisibleClip[]>([]);
  const { selection, model } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const gap = editor.visibleGap;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => setClips(editor.visibleClips(CLIP_LIST_LIMIT));
    // At most this often: a view that keeps changing, as while something lights up, still shows.
    const later = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        update();
      }, CLIP_LIST_DELAY_MS);
    };
    update();
    const stop = editor.subscribeView(later);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [editor]);

  if (!model) return null;
  const timecode = (seconds: number) =>
    formatTimecode(Math.round(seconds * model.rate.fps), model.rate);
  // Hundreds of clips can say the same, which takes far longer to put in words than to look up.
  const said = new Map<string, ReturnType<typeof aiMarkOf>>();
  const aiMark = (box: ClipBox) => {
    const mark = editor.ai.get(box.id);
    if (!mark) return undefined;
    const key = `${mark.doing}\n${mark.changed}\n${mark.worker}`;
    if (!said.has(key)) said.set(key, aiMarkOf(t, mark));
    return said.get(key);
  };

  return (
    <div
      className={styles.clipList}
      role="listbox"
      aria-multiselectable="true"
      aria-label={t("timeline.clips")}
    >
      {clips.map(({ box, row, left, top, width, height }) => (
        <div
          key={box.id}
          className={styles.clipItem}
          role="option"
          aria-selected={selection.has(box.id)}
          aria-label={[
            t("timeline.clipLabel", {
              name: labelOf(box),
              track: trackNameOf(row),
              start: timecode(box.start),
              end: timecode(box.end),
            }),
            ...(isFrozen(box.clip) ? [t("timeline.speed.frozen")] : []),
            ...(isReversed(box.clip) ? [t("timeline.speed.backwards")] : []),
            ...speedText(box.clip),
            ...(box.clip.hidden === true ? [t("timeline.disabled")] : []),
          ].join("，")}
          data-speed={speedMark(box.clip)}
          {...saying(effectsMark(box), syncMark(box), aiMark(box))}
          data-flash={editor.flashesOn(box.id) || undefined}
          data-blocked={editor.flashOf("blocked", box.id) > 0 || undefined}
          data-off={box.clip.hidden === true || undefined}
          style={{ left, top, width, height }}
        />
      ))}
      {gap && (
        <div
          className={styles.clipItem}
          role="option"
          aria-selected="true"
          aria-label={t("timeline.gapLabel", {
            track: trackNameOf(gap.row),
            start: timecode(gap.from),
            end: timecode(gap.to),
          })}
          data-gap=""
          style={{ left: gap.left, top: gap.top, width: gap.width, height: gap.height }}
        />
      )}
    </div>
  );
}

function Surface({
  editor,
  model,
  showMenu: show,
}: {
  editor: TimelineEditor;
  model: TimelineModel;
  showMenu: ShowMenu;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { input, media, clipPictures, keyframes, keybindings, sounds, voice, readiness, typing } =
    workbench;
  const labelOf = useClipLabel();
  const stage = useRef<HTMLDivElement>(null);
  const showMenu = useStageMenu(editor, stage, show);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const labels = useRef(labelOf);
  const lanes = keyframes.inTimeline;
  const popups = useKeyPopups(lanes);
  const painter = useRef<TimelinePainter>(undefined);
  /** The clips of one color whose color is open to change, and where. */
  const [colorAt, setColorAt] = useState<{ anchor: DOMRect; clips: readonly string[] }>();
  /** How the key of a volume line goes on, which a right click on it asks about. */
  const [volumeKey, setVolumeKey] = useState<{ x: number; y: number; bubble: boolean }>();

  useLayoutEffect(() => {
    labels.current = labelOf;
  });

  const events = useStage(
    editor,
    { stage, canvas, playhead },
    {
      paint: (element) => {
        const lanePainter = new LanePainter(lanes, keyframes.labelOfValue);
        return (painter.current = new TimelinePainter(element, editor, {
          labelOf: (box) => {
            // What people type into it shows here as well, unless they gave it a name.
            const typed = box.clip.name ? undefined : typing.getTyped().get(box.id);
            return typed ? onOneLine(typed.content.text) : labels.current(box);
          },
          secondOf: ({ id, clip }) => {
            const state = workbench.session.store?.getState();
            const typed = typing.getTyped().get(id)?.content;
            const { second } = typed ?? (state ? textContentOf(state, clip) : {});
            return (second && onOneLine(second)) || undefined;
          },
          peaksOf: (clip) => media.peaksOf(clip),
          stripOf: (clip) =>
            // A video and an image that moves have frames of their file.
            media.stripOfClip(clip) ?? clipPictures.stripOf(clip),
          hasFailed: (clip) => sounds.stateOf(clip)?.state === "failed",
          transitionLabelOf: (transition, use, row) =>
            transitionName(t, transition, use, mediaOfTrack(row.track.kind)),
          effectNamesOf: (types) =>
            types.map((type) => effectName(t, type)).join(EFFECT_NAMES_SEPARATOR),
          newTrackName: (kind, number) =>
            t("timeline.dropNewTrack", { track: t(`timeline.track.${kind}`, { number }) }),
          besideName: (row, side) =>
            t("timeline.newTrackBeside", {
              track: nameOfTrack(t, row),
              side: t(`timeline.side.${side}`),
            }),
          deltaText: (of, time) => t(`timeline.delta.${of}`, { time }),
          below: (context, theme, sharp) => {
            lanePainter.paint(context, theme, sharp);
            paintVoice(context, theme, editor, voice.live(), (seconds) =>
              t("voice.onTimeline", { time: takeTime(seconds) }),
            );
            lanes.paintRanges(context, theme);
            paintMarquee(context, lanes, theme);
            paintSnapLine(context, lanes, theme, sharp);
          },
        }));
      },
      repaintOn: (listener) => {
        const stopMedia = media.subscribe(listener);
        const stopPictures = clipPictures.subscribe(listener);
        const stopSounds = sounds.subscribe(listener);
        const stopVoice = voice.subscribeLive(listener);
        const stopTyping = typing.subscribe(listener);
        return () => {
          stopMedia();
          stopPictures();
          stopSounds();
          stopVoice();
          stopTyping();
        };
      },
      // The wheel works over the track headers too.
      wheelArea: (element) => element.closest(`.${styles.body as string}`),
      isTold: (pointer) =>
        stretchAt(editor, readiness.getSnapshot().stretches, pointer) !== undefined,
      openMenu: (pointer) => {
        if (stage.current) openMenu(pointer, stage.current.getBoundingClientRect());
      },
    },
  );

  /** A transition from its tab, which shows where it would go, and goes only where it can. */
  const onTransitionDrag = (event: DragEvent<HTMLDivElement>) => {
    const pick = transitionDrag.current();
    const pointer = pointerOf(event, event.currentTarget);
    if (pick && editor.showTransitionDrop(pointer, pick)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    } else {
      event.dataTransfer.dropEffect = "none";
    }
  };

  /** An effect from its tab, which lights up the clip it would go on, and goes only on one. */
  const onEffectDrag = (event: DragEvent<HTMLDivElement>) => {
    const pointer = pointerOf(event, event.currentTarget);
    if (effectDrag.current() !== undefined && editor.showEffectDrop(pointer)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    } else {
      event.dataTransfer.dropEffect = "none";
    }
  };

  const carriesMedia = (event: DragEvent) =>
    event.dataTransfer.types.includes(ASSET_DRAG_TYPE) ||
    event.dataTransfer.types.includes(SCENE_DRAG_TYPE) ||
    event.dataTransfer.types.includes(SOUND_DRAG_TYPE) ||
    event.dataTransfer.types.includes(TEMPLATE_DRAG_TYPE) ||
    event.dataTransfer.types.includes(TEXT_DRAG_TYPE) ||
    event.dataTransfer.types.includes(SOUND_TEMPLATE_DRAG_TYPE) ||
    event.dataTransfer.types.includes("Files");

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) {
      onTransitionDrag(event);
      return;
    }
    if (event.dataTransfer.types.includes(EFFECT_DRAG_TYPE)) {
      onEffectDrag(event);
      return;
    }
    if (!carriesMedia(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    editor.showDrop(pointerOf(event, event.currentTarget), mediaDrag.current());
  };

  /** Files from the computer come in first. Several go one after the other. */
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const pick = transitionDrag.current();
    if (pick && event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) {
      event.preventDefault();
      editor.dropTransition(pointerOf(event, event.currentTarget), pick);
      stage.current?.focus({ preventScroll: true });
      return;
    }
    const effect = effectDrag.current();
    if (effect !== undefined && event.dataTransfer.types.includes(EFFECT_DRAG_TYPE)) {
      event.preventDefault();
      editor.dropEffect(pointerOf(event, event.currentTarget), effect);
      stage.current?.focus({ preventScroll: true });
      return;
    }
    if (!carriesMedia(event)) return;
    event.preventDefault();
    // Where the preview showed it, snapped as it was.
    const pointer = pointerOf(event, event.currentTarget);
    const place = editor.dropPlaceAt(pointer);
    const captions = editor.captionPlaceAt(pointer);
    editor.showDrop(undefined);
    const picks = mediaDrag.current();
    mediaDrag.end();
    // From another window it only says what it is, as everything else.
    const template = event.dataTransfer.getData(TEMPLATE_DRAG_TYPE);
    if (template) {
      void workbench.sceneTemplates.drop(template, place);
      return;
    }
    const ready = event.dataTransfer.getData(SOUND_TEMPLATE_DRAG_TYPE);
    if (ready) {
      void workbench.soundTemplates.add(ready, place);
      return;
    }
    if (picks.length > 0) {
      editor.addSeveral(picks, place);
      return;
    }
    // From another window, which only says what it is.
    const dragged = event.dataTransfer.getData(ASSET_DRAG_TYPE);
    if (dragged) {
      const part = event.dataTransfer.getData(ASSET_PART_DRAG_TYPE);
      const only = part === "video" || part === "audio" ? part : undefined;
      editor.addMedia({ kind: "asset", id: dragged, ...(only && { only }) }, place);
      return;
    }
    const scene = event.dataTransfer.getData(SCENE_DRAG_TYPE);
    if (scene) {
      editor.addScene(scene, place);
      return;
    }
    const sound = event.dataTransfer.getData(SOUND_DRAG_TYPE);
    if (sound) {
      editor.addSound(sound, place);
      return;
    }
    void workbench.importDropped(event.dataTransfer, captions).then((ids) => {
      editor.addSeveral(
        ids.map((id) => ({ kind: "asset", id })),
        place,
      );
    });
  };

  /** Where the menu opened last, which is where what it opens points. */
  const menuPlace = useRef({ x: 0, y: 0 });
  /** The menu key or Shift+F10 came: the menu is about what is selected, as there is no pointer. */
  const menuKey = useRef(false);
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const { pointerType = "" } = event.nativeEvent as globalThis.PointerEvent;
    // A finger gets its menu from a long press, which TouchController decides on.
    if (input.isTouch(pointerType)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const byKey = menuKey.current;
    menuKey.current = false;
    if (byKey) openMenu(editor.menuPlace(), box, true);
    else openMenu(pointerOf(event, event.currentTarget), box);
  };

  const site: MenuSite = {
    editor,
    t,
    keyOf: (action) => {
      const combo = keybindings.keysFor(`timeline.${action}`)[0];
      return combo && formatCombo(combo, keybindings.platform);
    },
    hasCode: (clip) => workbench.codeOfClip(clip) !== undefined,
    openCode: (clip) => workbench.openClipCode(clip),
    isInAssets: (clip) => workbench.resourceOfClip(clip) !== undefined,
    showInAssets: (clip) => workbench.showClipInAssets(clip),
    openProperties: () => workbench.layout.openPanel("properties"),
    newScene: (place) => workbench.sceneTemplates.open({ place }),
    addCaption: (place) => workbench.typeNewText("caption", place),
    pickColor: (clips) => {
      const { x, y } = menuPlace.current;
      setColorAt({ anchor: new DOMRect(x, y, 0, 0), clips });
    },
    style: workbench.text,
    soundFailed: (clip) => sounds.stateOf(clip)?.state === "failed",
    retrySound: (clip) => sounds.retry(clip),
  };

  const openMenu = (pointer: Pointer, stageBox: DOMRect, byKey = false) => {
    if (!byKey) {
      if (popups.open(pointer, stageBox)) return;
      const body = editor.bodyAt(pointer);
      const onKey = body && editor.onClips?.menu?.(pointer, body);
      if (onKey) {
        setVolumeKey({ x: onKey.x + stageBox.left, y: onKey.y + stageBox.top, bubble: false });
        return;
      }
    }
    const { label, groups } = menuAt(pointer);
    const place = { x: pointer.x + stageBox.left, y: pointer.y + stageBox.top };
    menuPlace.current = place;
    showMenu({ ...place, label, groups });
  };

  /** Selects what is at a place, and says what its menu has, see menus.ts. */
  const menuAt = (pointer: Pointer): { readonly label: string; readonly groups: MenuGroups } => {
    const hit = editor.hitAt(pointer);
    const seconds = Math.max(editor.timeAt(pointer.x), 0);
    const frame = frameAt(seconds, model.rate);
    switch (hit.kind) {
      case "marker":
        editor.selectMarker(hit.box.id);
        return { label: t("timeline.marker.title"), groups: markerMenu(site, hit.box) };
      case "ruler":
      case "marks":
      case "end":
        return { label: t("timeline.menu.ruler"), groups: rulerMenu(site, frame) };
      case "join":
        editor.selectJoin(hit.join.id);
        return {
          label: t("transition.uses.join"),
          groups: joinMenu(site, hit.join, hit.row),
        };
      case "clip": {
        const { box, row, transition } = hit;
        if (transition) {
          editor.selectTransition(box.id, transition);
          return {
            label: t(`transition.uses.${transition}`),
            groups: transitionMenu(site, box, row, transition),
          };
        }
        editor.selectForMenu(box.id);
        return { label: t("timeline.clips"), groups: clipMenu(site, box, row, frame) };
      }
      case "lane":
      case "empty": {
        const row = hit.kind === "lane" ? hit.row : undefined;
        const gap = row !== undefined && !row.track.locked && editor.selectGapAt(pointer);
        return {
          label: t("timeline.menu.empty"),
          groups: emptyMenu(site, { row, seconds, frame, gap }),
        };
      }
    }
  };

  /**
   * A double click opens what is there: the name of a clip to change it, and anywhere else on it
   * its code, its file, or its properties.
   */
  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    const pointer = pointerOf(event, event.currentTarget);
    if (pointer.y >= RULER_HEIGHT && popups.doubleClick(pointer)) return;
    const hit = editor.hitAt(pointer);
    if (hit.kind === "marker") editor.editMarker(hit.box.id);
    else if (hit.kind === "end") editor.setFollowsContent(true);
    // The other tools do something with each click, and Shift and Ctrl choose more than one.
    if (editor.getSnapshot().tool !== "select" || pointer.shift || pointer.mod) return;
    if (hit.kind === "join") {
      editor.selectJoin(hit.join.id);
      site.openProperties();
    } else if (hit.kind === "clip" && !hit.expander && !hit.handle) {
      if (hit.transition) {
        editor.selectTransition(hit.box.id, hit.transition);
        site.openProperties();
        return;
      }
      const { clip } = hit.box;
      // Captions are changed in their list, where the ones around them are.
      if (hit.row.track.kind === "caption") {
        workbench.openCaptions(clip.id);
        return;
      }
      // The name of a text that has none is what it says.
      if (painter.current?.nameAt(pointer) === clip.id && !hit.row.track.locked)
        editor.renameClip(clip.id);
      else if (workbench.typing.start(clip.id, { select: "all" })) return;
      else if (site.hasCode(clip)) site.openCode(clip);
      else if (site.isInAssets(clip)) site.showInAssets(clip);
      else site.openProperties();
    } else if (hit.kind === "lane" && hit.row.track.kind === "caption" && !hit.row.track.locked) {
      site.addCaption({ row: hit.row, seconds: editor.timeAt(pointer.x) });
    }
  };

  const lanesHeight = () => editor.height - RULER_HEIGHT;
  const withSections = useShowsSections(editor);

  return (
    <div className={withSections ? `${styles.surface} ${styles.withSections}` : styles.surface}>
      {withSections && (
        <>
          <SectionBand editor={editor} showMenu={showMenu} />
          <div className={styles.sectionBar} />
        </>
      )}
      <div
        ref={stage}
        className={styles.stage}
        tabIndex={0}
        role="group"
        aria-label={t("panel.timeline.title")}
        {...events}
        onKeyDown={(event) => {
          const { key, shiftKey } = event;
          menuKey.current = key === "ContextMenu" || (key === "F10" && shiftKey);
          if (typesOnEnter(workbench, event)) event.preventDefault();
        }}
        onPointerDownCapture={() => {
          menuKey.current = false;
        }}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        // The browser goes by the last of the two, and the one under the pointer changes as the
        // drop shows: without this a drop right after would not come.
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={() => {
          editor.showDrop(undefined);
          editor.showTransitionDrop(undefined);
          editor.showEffectDrop(undefined);
        }}
        onDrop={onDrop}
      >
        <canvas ref={canvas} className={styles.canvas} />
        <ClipList editor={editor} />
        <AiAwaySigns editor={editor} />
        <MarkList editor={editor} />
        <MarkerList editor={editor} />
        <DropStatus editor={editor} />
        <ClipNameBox editor={editor} />
        <KeyList area={lanes} />
        {model.boxes.size === 0 && <p className={styles.hint}>{t("timeline.emptyHint")}</p>}
        <div
          ref={playhead}
          className={styles.playhead}
          role="slider"
          aria-label={t("timeline.playhead")}
          aria-valuemin={0}
          aria-valuemax={Math.round(model.duration * model.rate.fps)}
          aria-orientation="horizontal"
          tabIndex={-1}
        />
      </div>
      <div className={styles.barRight} style={{ paddingTop: RULER_HEIGHT }}>
        <ZoomBar
          axis="y"
          label={t("timeline.scrollY")}
          handleLabel={t("timeline.handleY")}
          handleUsage={t("timeline.help.zoomHandleY")}
          subscribe={editor.subscribeView}
          read={() => ({
            content: editor.contentHeight - RULER_HEIGHT,
            view: lanesHeight(),
            offset: editor.scrollY,
          })}
          scrollTo={(offset) => editor.setScroll(editor.scrollX, offset)}
          beginZoom={(edge) => {
            const start = editor.rowScale;
            const y = edge === "start" ? editor.height : RULER_HEIGHT;
            return (ratio) => editor.zoomRowsAround(y, start / ratio / editor.rowScale);
          }}
        />
      </div>
      <ZoomBar
        axis="x"
        label={t("timeline.scrollX")}
        handleLabel={t("timeline.handleX")}
        handleUsage={t("timeline.help.zoomHandleX")}
        subscribe={editor.subscribeView}
        read={() => {
          // Holding the playhead in the middle, it goes from before 0 to past the end.
          const { min, max } = editor.scrollRange;
          return {
            content: max - min + editor.width,
            view: editor.width,
            offset: editor.scrollX - min,
          };
        }}
        scrollTo={(offset) => editor.setScroll(offset + editor.scrollRange.min, editor.scrollY)}
        beginZoom={(edge) => {
          const start = editor.pixelsPerSecond;
          const x = edge === "start" ? editor.width : 0;
          return (ratio) => editor.zoomAround(x, start / ratio / editor.pixelsPerSecond);
        }}
      />
      {popups.element}
      {volumeKey && !volumeKey.bubble && (
        <PopupMenu
          label={t("keyframes.keys")}
          x={volumeKey.x}
          y={volumeKey.y}
          groups={[
            [
              {
                id: "interp",
                label: t("keyframes.interpMore"),
                disabled: !keyframes.canEase,
                run: () => setVolumeKey({ ...volumeKey, bubble: true }),
              },
            ],
            [
              {
                id: "delete",
                label: t("keyframes.action.delete"),
                run: () => keyframes.deleteSelected(),
              },
            ],
          ]}
          onClose={() => setVolumeKey((open) => (open?.bubble ? open : undefined))}
        />
      )}
      {volumeKey?.bubble && (
        <InterpBubble
          keyframes={keyframes}
          anchor={new DOMRect(volumeKey.x - 4, volumeKey.y - 4, 8, 8)}
          onClose={() => setVolumeKey(undefined)}
        />
      )}
      {colorAt && <ClipColorBubble {...colorAt} onClose={() => setColorAt(undefined)} />}
      <MarkerBubble editor={editor} stage={stage} />
      <ReadinessBar editor={editor} stage={stage} />
    </div>
  );
}

export function TimelinePanel() {
  const { timeline: editor, keyframes, overlay } = useWorkbench();
  const { t } = useTranslation();
  const { model } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const [popup, setPopup] = useState<PopupState>();

  if (!model) return <div className={styles.missing}>{t("timeline.missing")}</div>;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A menu opened from here is part of this panel for React, but it has its own Escape.
    if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
    if (editor.cancelDrag() || editor.cancelCut()) return;
    if (keyframes.selection.size > 0) keyframes.clearSelection();
    // From something in a scene it goes back to all of the clip first.
    else if (!overlay.focus.leave()) editor.clearSelection();
  };

  return (
    <div className={styles.panel} onKeyDown={onKeyDown}>
      <Toolbar editor={editor} />
      <div className={styles.body}>
        <TrackHeaders editor={editor} model={model} showMenu={setPopup} />
        <Surface editor={editor} model={model} showMenu={setPopup} />
      </div>
      {popup && <PopupMenu {...popup} onClose={() => setPopup(undefined)} />}
    </div>
  );
}
