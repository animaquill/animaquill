import type { ClipState } from "@animaquill/core";
import { JOIN_ALIGNS } from "@animaquill/schema";
import type { TFunction } from "i18next";
import type { MenuItem } from "../parts/Menu.tsx";
import type { TimelineAction } from "./actions.ts";
import type { DropPlace, TimelineEditor } from "./editor.ts";
import { frameAt } from "./frames.ts";
import type { MarkerBox } from "./markers.ts";
import type { ClipBox, Edge, JoinBox, Row } from "./model.ts";
import { SPEEDS, formatSpeed } from "./speed.ts";
import type { TextActions } from "../text/actions.ts";

/**
 * The menus of the right mouse button on the timeline, by what is under it: a clip, a transition,
 * a marker, a section, the ruler, a gap, an empty place and the header of a track. They hold what
 * can be done there now and nothing else, in groups, with the keys that do the same on the right.
 * What works at the place people pointed at, and not at the playhead, says so and has no key.
 */

export type MenuGroups = readonly (readonly MenuItem[])[];

/** What the menus need besides the timeline. */
export interface MenuSite {
  readonly editor: TimelineEditor;
  readonly t: TFunction;
  /** The key of an action as people have it now, written as on their computer. */
  readonly keyOf: (action: TimelineAction) => string | undefined;
  /** Whether what a clip shows has code to open, and opening it. */
  readonly hasCode: (clip: ClipState) => boolean;
  openCode(clip: ClipState): void;
  /** Whether what a clip shows is one of the things of the assets tab, and showing it there. */
  readonly isInAssets: (clip: ClipState) => boolean;
  showInAssets(clip: ClipState): void;
  openProperties(): void;
  /** Adds a caption at a place of a track, and types into it. */
  addCaption(place: { readonly row: Row; readonly seconds: number }): void;
  /** The look of a text, to give it to others. */
  readonly style: Pick<TextActions, "copyable" | "canPasteStyle" | "copyStyle" | "pasteStyle">;
  /** Whether code could not make the sound of a clip, and trying again. */
  readonly soundFailed: (clip: ClipState) => boolean;
  retrySound(clip: ClipState): void;
  /** Opens the panel to pick a new scene from, which goes where people pointed. */
  newScene(place: DropPlace): void;
  /** Opens the color of clips that are only a color, where people pointed. */
  pickColor(clips: readonly string[]): void;
}

type Item = MenuItem | undefined | false;

/** Without what cannot be done now, and without groups that are left with nothing. */
function groupsOf(...groups: readonly (readonly Item[])[]): MenuGroups {
  return groups
    .map((group) => group.filter((item): item is MenuItem => item !== undefined && item !== false))
    .filter((group) => group.length > 0);
}

/** An item that does what an action does, with its key. */
function withKey(
  { keyOf }: Pick<MenuSite, "keyOf">,
  action: TimelineAction,
  label: string,
  run: () => void,
  more: Partial<MenuItem> = {},
): MenuItem {
  const shortcut = keyOf(action);
  return { id: action, label, run, ...(shortcut !== undefined && { shortcut }), ...more };
}

const propertiesItem = ({ t, openProperties }: MenuSite): MenuItem => ({
  id: "properties",
  label: t("timeline.menu.properties"),
  run: openProperties,
});

/** How fast the selected clips go: the usual speeds, one of their own, and which way. */
export function speedItems(site: Pick<MenuSite, "editor" | "t" | "keyOf">): MenuGroups {
  const { editor, t } = site;
  const { speed } = editor;
  const { shared } = speed;
  return groupsOf(
    SPEEDS.map((value) => ({
      id: `speed-${value}`,
      label: formatSpeed(value),
      selected: shared === value,
      run: () => speed.apply({ speed: value }),
    })),
    [withKey(site, "changeSpeed", t("timeline.menu.customSpeed"), () => speed.ask())],
    [
      withKey(site, "reverse", t("timeline.menu.reverse"), () => speed.turnAround(), {
        checked: speed.reversed,
      }),
      speed.changes({ reset: true }) &&
        withKey(site, "resetSpeed", t("timeline.menu.resetSpeed"), () =>
          speed.apply({ reset: true }),
        ),
    ],
  );
}

/** Speed, standing still at the playhead or else where people pointed, and starting over. */
function timeItems(site: MenuSite, frame: number): readonly Item[] {
  const { speed } = site.editor;
  const { t } = site;
  const here = !speed.canFreezeAt() && speed.canFreezeAt(frame);
  return [
    speed.targets.length > 0 && {
      id: "speed",
      label: t("timeline.menu.speed"),
      run: () => {},
      items: speedItems(site),
    },
    ...(speed.canFreezeAt()
      ? [
          withKey(site, "freeze", t("timeline.menu.freeze"), () => speed.freeze("insert")),
          withKey(site, "freezeRest", t("timeline.menu.freezeRest"), () => speed.freeze("rest")),
        ]
      : []),
    here && {
      id: "freezeHere",
      label: t("timeline.menu.freezeHere"),
      run: () => speed.freeze("insert", frame),
    },
    here && {
      id: "freezeRestHere",
      label: t("timeline.menu.freezeRestHere"),
      run: () => speed.freeze("rest", frame),
    },
    speed.looping !== undefined &&
      withKey(site, "toggleLoop", t("timeline.menu.loop"), () => speed.toggleLoop(), {
        checked: speed.looping,
      }),
  ];
}

/**
 * The menu of a clip, which is about all the clips that are selected. `frame` is where people
 * pointed. What works with AI goes in a group of its own on top of these.
 */
export function clipMenu(site: MenuSite, box: ClipBox, row: Row, frame: number): MenuGroups {
  const { editor, t } = site;
  const { clip } = box;
  const { extras } = editor;
  const alone = editor.clipToRename !== undefined;
  const about: readonly Item[] = [
    alone &&
      site.hasCode(clip) && {
        id: "openCode",
        label: t("timeline.menu.openCode"),
        run: () => site.openCode(clip),
      },
    alone &&
      site.isInAssets(clip) && {
        id: "reveal",
        label: t("timeline.menu.reveal"),
        run: () => site.showInAssets(clip),
      },
    extras?.canOpen(box) === true &&
      withKey(
        site,
        "toggleProperties",
        t(extras.isOpen(box) ? "timeline.closeProperties" : "timeline.openProperties"),
        () => extras.toggle(box),
      ),
    propertiesItem(site),
  ];
  const copy = withKey(site, "copy", t("timeline.menu.copy"), () => editor.copySelection());
  // A locked track is there to look at: nothing of it changes until the lock is off.
  if (row.track.locked) {
    const unlock = {
      id: "unlock",
      label: t("timeline.menu.unlock"),
      run: () => editor.updateTrack(row.id, { locked: false }),
    };
    return groupsOf([copy], [unlock], [propertiesItem(site)]);
  }
  const { linkAction, enableAction, clipToRename, selectedColors } = editor;
  const trims: MenuItem = {
    id: "trim",
    label: t("timeline.menu.trim"),
    run: () => {},
    items: [
      [
        withKey(site, "rippleTrimStart", t("timeline.menu.trimStart"), () =>
          editor.rippleTrimToPlayhead("start"),
        ),
        withKey(site, "rippleTrimEnd", t("timeline.menu.trimEnd"), () =>
          editor.rippleTrimToPlayhead("end"),
        ),
      ],
    ],
  };
  return groupsOf(
    [
      withKey(site, "cut", t("timeline.menu.cut"), () => editor.cutSelection()),
      copy,
      editor.hasClipboard && withKey(site, "paste", t("timeline.menu.paste"), () => editor.paste()),
      withKey(site, "delete", t("timeline.menu.delete"), () => editor.deleteSelection()),
      withKey(site, "rippleDelete", t("timeline.menu.rippleDelete"), () => editor.rippleDelete()),
    ],
    [
      // Not where it would cut others: with the playhead outside of this one it cuts what is there.
      editor.canSplitClipAt(box.id, editor.frame)
        ? withKey(site, "split", t("timeline.menu.split"), () => editor.splitAtPlayhead())
        : editor.canSplitClipAt(box.id, frame) && {
            id: "splitHere",
            label: t("timeline.menu.splitHere"),
            run: () => editor.splitClipAt(box.id, frame),
          },
      editor.canRippleTrim && trims,
    ],
    timeItems(site, frame),
    [
      site.style.copyable !== undefined && {
        id: "copyStyle",
        label: t("text.copyStyle"),
        run: () => site.style.copyStyle(),
      },
      site.style.canPasteStyle && {
        id: "pasteStyle",
        label: t("text.pasteStyle"),
        run: () => void site.style.pasteStyle(),
      },
    ],
    [
      clipToRename !== undefined &&
        withKey(site, "renameClip", t("timeline.menu.rename"), () =>
          editor.renameClip(clipToRename),
        ),
      selectedColors && {
        id: "color",
        label: t("timeline.pickColor"),
        run: () => site.pickColor(selectedColors.clips),
      },
      enableAction &&
        withKey(site, "toggleEnabled", t(`timeline.menu.${enableAction}`), () =>
          editor.toggleEnabled(),
        ),
      // One of the two, whichever Ctrl+L would do, and moving back in step where it is not.
      linkAction &&
        withKey(site, "toggleLink", t(`timeline.${linkAction}`), () => editor.toggleLink()),
      editor.outOfSync(box.id) !== undefined && {
        id: "moveIntoSync",
        label: t("timeline.moveIntoSync"),
        run: () => editor.moveIntoSync(box.id),
      },
      site.soundFailed(clip) && {
        id: "retry",
        label: t("sound.retry"),
        run: () => site.retrySound(clip),
      },
    ],
    about,
  );
}

/** The menu of a transition at an edge of a clip. */
export function transitionMenu(site: MenuSite, box: ClipBox, row: Row, edge: Edge): MenuGroups {
  const { editor, t } = site;
  if (row.track.locked) return groupsOf([propertiesItem(site)]);
  return groupsOf(
    [
      withKey(site, "delete", t("transition.delete"), () =>
        editor.setTransition(box.id, edge, null),
      ),
    ],
    [propertiesItem(site)],
  );
}

/**
 * The menu of a transition between two clips: where it is around the cut, and taking it away.
 * Another one takes its place from the transitions tab.
 */
export function joinMenu(site: MenuSite, join: JoinBox, row: Row): MenuGroups {
  const { editor, t } = site;
  if (row.track.locked) return groupsOf([propertiesItem(site)]);
  const align = join.join.transition.align ?? "center";
  return groupsOf(
    JOIN_ALIGNS.map((place) => ({
      id: `align-${place}`,
      label: t(`transition.align.${place}`),
      selected: align === place,
      run: () => editor.updateJoin(join.id, { align: place }),
    })),
    [withKey(site, "delete", t("transition.delete"), () => editor.removeJoin(join.id))],
    [propertiesItem(site)],
  );
}

export function markerMenu(site: MenuSite, box: MarkerBox): MenuGroups {
  const { editor, t } = site;
  const { model } = editor;
  return groupsOf(
    [
      {
        id: "editMarker",
        label: t("timeline.marker.edit"),
        run: () => editor.editMarker(box.id),
      },
      model !== undefined &&
        frameAt(box.time, model.rate) !== editor.frame && {
          id: "goToMarker",
          label: t("timeline.menu.goTo"),
          run: () => editor.goTo(frameAt(box.time, model.rate)),
        },
    ],
    [withKey(site, "delete", t("timeline.marker.remove"), () => editor.removeMarker(box.id))],
  );
}

/** The menu of the ruler, about the frame people pointed at. */
export function rulerMenu(site: MenuSite, frame: number): MenuGroups {
  const { editor, t } = site;
  return groupsOf(
    [
      { id: "markIn", label: t("timeline.menu.markIn"), run: () => editor.markIn(frame) },
      { id: "markOut", label: t("timeline.menu.markOut"), run: () => editor.markOut(frame) },
      editor.hasMarks &&
        withKey(site, "clearMarks", t("timeline.menu.clearMarks"), () => editor.clearMarks()),
    ],
    [
      addMarkerItem(site, frame),
      editor.canSplitSectionAt(frame) && {
        id: "splitSection",
        label: t("timeline.menu.splitSection"),
        run: () => editor.splitSectionAt(frame),
      },
    ],
    [
      editor.canEndAt(frame) && {
        id: "endHere",
        label: t("timeline.menu.endHere"),
        run: () => editor.setEnd(frame),
      },
      // An empty timeline has no length to keep, so there it always follows.
      (!editor.followsContent || editor.visibleDuration > 0) && {
        id: "followContent",
        label: t("timeline.followContent"),
        checked: editor.followsContent,
        run: () => editor.setFollowsContent(!editor.followsContent),
      },
    ],
  );
}

const addMarkerItem = ({ editor, t }: MenuSite, frame: number): MenuItem => ({
  id: "addMarker",
  label: t("timeline.menu.addMarker"),
  run: () => editor.addMarker(frame),
});

/** Where an empty place is: on a track, or under all of them. */
export interface EmptyPlace {
  readonly row: Row | undefined;
  readonly seconds: number;
  readonly frame: number;
  /** It is between two clips, and selected, so that it can be closed. */
  readonly gap: boolean;
}

/** The menu of an empty place: what goes in there, and closing it where it is a gap. */
export function emptyMenu(site: MenuSite, place: EmptyPlace): MenuGroups {
  const { editor, t } = site;
  const { row, seconds, frame } = place;
  if (row?.track.locked || row?.gone) return groupsOf([addMarkerItem(site, frame)]);
  const kind = row?.track.kind;
  const lane = (row?.top ?? 0) + 1;
  return groupsOf(
    [
      place.gap &&
        withKey(site, "rippleDelete", t("timeline.menu.closeGap"), () => editor.rippleDelete()),
    ],
    [
      editor.hasClipboard && {
        id: "pasteHere",
        label: t("timeline.menu.pasteHere"),
        run: () => editor.paste(undefined, { frame, row }),
      },
    ],
    [
      kind === "video" && {
        id: "addScene",
        label: t("timeline.menu.newScene"),
        run: () => site.newScene({ lane, seconds }),
      },
      kind === "video" &&
        row && {
          id: "addColor",
          label: t("timeline.menu.newColor"),
          run: () => editor.addColorClip({ row, seconds }),
        },
      kind === "caption" &&
        row && {
          id: "addCaption",
          label: t("timeline.menu.newCaption"),
          run: () => site.addCaption({ row, seconds }),
        },
      kind === "audio" && {
        id: "addSound",
        label: t("timeline.menu.newSound"),
        run: () => editor.createSound({ lane, seconds }),
      },
      addMarkerItem(site, frame),
    ],
    // Under the tracks, where the next one would be.
    kind === undefined ? newTrackItems(site) : [],
  );
}

const NEW_TRACKS = [
  ["video", "timeline.action.addVideoTrack"],
  ["audio", "timeline.action.addAudioTrack"],
  ["caption", "timeline.action.addCaptionTrack"],
] as const;

const newTrackItems = ({ editor, t }: MenuSite): MenuItem[] =>
  NEW_TRACKS.map(([kind, label]) => ({
    id: `track-${kind}`,
    label: t(label),
    run: () => editor.addTrack(kind),
  }));

/** The menu of the header of a track: its switches, its place among the others, and new ones. */
export function trackMenu(
  { editor, t }: Pick<MenuSite, "editor" | "t">,
  row: Row,
  own: { readonly rename: () => void; readonly remove: () => void },
): MenuGroups {
  const { track } = row;
  const locked = track.locked === true;
  const change = (
    id: string,
    label: string,
    checked: boolean,
    changes: Readonly<Record<string, unknown>>,
  ): MenuItem => ({
    id,
    label,
    checked,
    run: () => editor.updateTrack(row.id, changes),
  });
  const switches =
    track.kind === "audio"
      ? [
          change("mute", t("timeline.menu.mute"), track.muted === true, { muted: !track.muted }),
          change("solo", t("timeline.menu.solo"), track.solo === true, { solo: !track.solo }),
        ]
      : [change("hide", t("timeline.menu.hide"), track.hidden === true, { hidden: !track.hidden })];
  return groupsOf(
    [{ id: "rename", label: t("timeline.renameTrack"), run: () => own.rename() }],
    [change("lock", t("timeline.menu.lock"), locked, { locked: !locked }), ...switches],
    [
      {
        id: "addAbove",
        label: t("timeline.menu.addAbove"),
        run: () => editor.addTrackBeside(row.id, "above"),
      },
      {
        id: "addBelow",
        label: t("timeline.menu.addBelow"),
        run: () => editor.addTrackBeside(row.id, "below"),
      },
      editor.canShiftTrack(row.id, -1) && {
        id: "up",
        label: t("timeline.moveTrackUp"),
        run: () => editor.shiftTrack(row.id, -1),
      },
      editor.canShiftTrack(row.id, 1) && {
        id: "down",
        label: t("timeline.moveTrackDown"),
        run: () => editor.shiftTrack(row.id, 1),
      },
    ],
    [
      !locked && {
        id: "remove",
        label: t("timeline.removeTrack"),
        danger: true,
        run: () => own.remove(),
      },
    ],
  );
}

/** The menu of a section, over the ruler. */
export function sectionMenu(
  { editor, t }: Pick<MenuSite, "editor" | "t">,
  index: number,
  rename: () => void,
): MenuGroups {
  const sections = editor.model?.sections ?? [];
  const id = sections[index]?.id;
  if (id === undefined) return [];
  return groupsOf(
    [
      { id: "renameSection", label: t("timeline.section.rename"), run: rename },
      editor.canSplitSection && {
        id: "splitSection",
        label: t("timeline.section.split"),
        run: () => editor.splitSectionAtPlayhead(),
      },
    ],
    [
      sections.length > 1 && {
        id: "mergeSection",
        label: t(index === 0 ? "timeline.section.mergeNext" : "timeline.section.merge"),
        run: () => editor.removeSection(id),
      },
    ],
  );
}
