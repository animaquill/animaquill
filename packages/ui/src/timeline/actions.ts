import { objectNameOf } from "../chat/change-value.ts";
import type zhCN from "../i18n/zh-CN.json";
import type { ObjectFocus } from "../overlay/focus.ts";
import type { Action, ActionMenu, ActionRegistry } from "../workbench/actions.ts";
import type { TimelineEditor } from "./editor.ts";

export type TimelineAction = keyof typeof zhCN.timeline.action;

/**
 * Keys that show under the clips. While some are selected, what people do is about those and never
 * about clips, even though keys select their clips: what cannot be done to them says why instead.
 */
export interface LaneKeys {
  readonly hasSelection: boolean;
  /** Whether any of the selected keys that show here can change. */
  readonly canChangeSelection: boolean;
  readonly hasClipboard: boolean;
  nudge(frames: number): void;
  deleteSelected(): void;
  copySelected(): void;
  cutSelected(): void;
  clearSelection(): void;
  paste(): void;
}

/** The groups of the menu of the timeline, by what is in them. */
type MenuGroup =
  | "clipboard"
  | "remove"
  | "edit"
  | "clip"
  | "add"
  | "tracks"
  | "trim"
  | "speed"
  | "marked"
  | "chosen"
  | "nudge"
  | "slip"
  | "tools"
  | "switches"
  | "play"
  | "marks"
  | "goToMarks"
  | "markers"
  | "sections"
  | "zoom"
  | "rows"
  | "follow";

/** The groups that are in menus of their own: which one, and with what together there. */
const SUBMENUS: Partial<
  Record<MenuGroup, readonly [id: keyof typeof zhCN.timeline.submenu, part: string]>
> = {
  add: ["add", "clips"],
  tracks: ["add", "tracks"],
  trim: ["trim", "trim"],
  speed: ["trim", "speed"],
  marked: ["trim", "marked"],
  chosen: ["trim", "chosen"],
  nudge: ["move", "nudge"],
  slip: ["move", "slip"],
  tools: ["tools", "tools"],
  switches: ["tools", "switches"],
  play: ["play", "play"],
  marks: ["marks", "marks"],
  goToMarks: ["marks", "goTo"],
  markers: ["markers", "markers"],
  sections: ["markers", "sections"],
  zoom: ["view", "zoom"],
  rows: ["view", "rows"],
  follow: ["view", "follow"],
};

/** Keys as people know them from Premiere. Everything can be changed in the list of shortcuts. */
export function registerTimelineActions(
  actions: ActionRegistry,
  editor: TimelineEditor,
  keys: LaneKeys,
  /** Opens the panel to pick a new scene from. */
  newScene: () => void,
  /** Adds a text at the playhead and types into it. */
  type: (kind: "title" | "caption") => void = () => {},
  /** What is selected in the scene of the selected clip, on the picture. */
  inScene?: Pick<ObjectFocus, "described" | "canReset" | "reset">,
): void {
  const hasTimeline = () => editor.model !== undefined;
  const hasKeys = () => keys.hasSelection;
  const hasSelection = () => editor.getSnapshot().selection.size > 0;
  const toggleProperties = () => {
    const { extras, model } = editor;
    const { selection } = editor.getSnapshot();
    const boxes = [...selection].flatMap((id) => {
      const box = model?.boxes.get(id);
      return box && extras?.canOpen(box) ? [box] : [];
    });
    const closing = boxes.some((box) => extras?.isOpen(box));
    extras?.toggleAll(boxes.filter((box) => extras.isOpen(box) === closing));
  };

  /**
   * Where the groups are in the menu of the timeline: what people do all the time is right there,
   * and the rest in menus of its own by what it is about, so that the menu fits on any screen.
   */
  const placeOf = (group: MenuGroup): Pick<ActionMenu, "name" | "group" | "submenu" | "last"> => {
    // Where every program has them, and not once more in the menu of the timeline.
    if (group === "clipboard" || group === "remove") return { name: "edit", group };
    const place = SUBMENUS[group];
    if (!place) return { name: "timeline", group };
    const [id, part] = place;
    return {
      name: "timeline",
      group: "more",
      last: true,
      submenu: { id, title: (t) => t(`timeline.submenu.${id}`), part },
    };
  };

  const add = (
    id: TimelineAction,
    run: () => void,
    {
      group,
      ...extra
    }: Pick<Action, "keys" | "repeats" | "enabled" | "selected" | "release"> & {
      readonly group?: MenuGroup;
    } = {},
  ) =>
    actions.register({
      id: `timeline.${id}`,
      // The palette and the list of shortcuts have no context, a menu called 时间轴 has.
      title: (t) => t("timeline.command", { action: t(`timeline.action.${id}`) }),
      run,
      scope: "timeline",
      enabled: hasTimeline,
      ...(group === undefined
        ? {}
        : {
            menu: {
              ...placeOf(group),
              title: (t) => t(`timeline.action.${id}`),
            },
          }),
      ...extra,
    });

  const whileSelected = () => hasTimeline() && (hasSelection() || hasKeys());
  add(
    "cut",
    () => {
      if (hasKeys()) keys.cutSelected();
      else editor.cutSelection();
    },
    {
      keys: ["mod+x"],
      enabled: () => hasKeys() || editor.canCut,
      group: "clipboard",
    },
  );
  add(
    "copy",
    () => {
      if (hasKeys()) keys.copySelected();
      else editor.copySelection();
    },
    { keys: ["mod+c"], enabled: whileSelected, group: "clipboard" },
  );
  // There is one clipboard: copying clips lets go of keys, and copying keys of clips.
  add(
    "paste",
    () => {
      if (keys.hasClipboard) keys.paste();
      else editor.paste();
    },
    {
      keys: ["mod+v"],
      enabled: () => hasTimeline() && (editor.hasClipboard || keys.hasClipboard),
      group: "clipboard",
    },
  );
  // Premiere's paste insert: what follows the playhead moves on to make room.
  add("pasteInsert", () => editor.paste(true), {
    keys: ["mod+shift+v"],
    enabled: () => hasTimeline() && editor.hasClipboard,
    group: "clipboard",
  });

  // Everywhere, as the picture is where the text goes: T as in Premiere, whose tool puts one there.
  for (const [id, kind, key] of [
    ["addTitle", "title", "t"],
    ["addCaption", "caption", "shift+t"],
  ] as const) {
    actions.register({
      id: `timeline.${id}`,
      title: (t) => t("timeline.command", { action: t(`timeline.action.${id}`) }),
      run: () => type(kind),
      keys: [key],
      enabled: hasTimeline,
      menu: {
        ...placeOf("add"),
        title: (t) => t(`timeline.action.${id}`),
      },
    });
  }
  add("addColor", () => editor.addColorClip(), { group: "add" });
  add("addScene", newScene, { group: "add" });
  add("addSound", () => editor.createSound(), { group: "add" });
  add("addVideoTrack", () => editor.addTrack("video"), { group: "tracks" });
  add("addAudioTrack", () => editor.addTrack("audio"), { group: "tracks" });
  add("addCaptionTrack", () => editor.addTrack("caption"), { group: "tracks" });

  // Nudging clips by frames, with the keys of Premiere. Alt+Left is Back in a browser on Windows:
  // it stays taken as long as there is a timeline, also with nothing selected, so that a slip of
  // the hand does not leave the page (Chrome and Firefox give it to the page first, tried with real
  // key presses, 2026-11-17). Selected keys go first, as with the arrows alone.
  const nudge = (frames: number) => () => {
    if (keys.canChangeSelection) keys.nudge(frames);
    else editor.nudge(frames);
  };
  add("nudgeLeft", nudge(-1), { keys: ["alt+left"], repeats: true, group: "nudge" });
  add("nudgeRight", nudge(1), { keys: ["alt+right"], repeats: true, group: "nudge" });
  add("nudgeLeftFive", nudge(-5), { keys: ["alt+shift+left"], repeats: true });
  add("nudgeRightFive", nudge(5), { keys: ["alt+shift+right"], repeats: true });
  const canNudge = () => hasTimeline() && editor.canNudge;
  add("moveTrackUp", () => editor.moveToTrack(-1), {
    keys: ["alt+up"],
    enabled: canNudge,
    group: "nudge",
  });
  add("moveTrackDown", () => editor.moveToTrack(1), {
    keys: ["alt+down"],
    enabled: canNudge,
    group: "nudge",
  });
  for (const [id, run, key, group] of [
    ["slipLeft", () => editor.slip(-1), "mod+alt+left", "slip"],
    ["slipRight", () => editor.slip(1), "mod+alt+right", "slip"],
    ["slipLeftFive", () => editor.slip(-5), "mod+alt+shift+left", undefined],
    ["slipRightFive", () => editor.slip(5), "mod+alt+shift+right", undefined],
    ["slideLeft", () => editor.slide(-1), "alt+,", "slip"],
    ["slideRight", () => editor.slide(1), "alt+.", "slip"],
    ["slideLeftFive", () => editor.slide(-5), "alt+shift+,", undefined],
    ["slideRightFive", () => editor.slide(5), "alt+shift+.", undefined],
  ] as const) {
    add(id, run, { keys: [key], repeats: true, enabled: canNudge, ...(group && { group }) });
  }

  add("split", () => editor.splitAtPlayhead(), {
    // Where there is nothing to cut it says why.
    keys: ["mod+k"],
    group: "edit",
  });
  // Ctrl+L, as in Premiere. Chrome and Firefox give it to the page first, and the address bar
  // does not get it when the page keeps it (tried with real key presses, 2026-11-17). The menu
  // says which of the two it does now.
  actions.register({
    id: "timeline.toggleLink",
    title: (t) => t("timeline.command", { action: t("timeline.action.toggleLink") }),
    run: () => editor.toggleLink(),
    keys: ["mod+l"],
    scope: "timeline",
    enabled: () => editor.canLink || editor.canUnlink,
    menu: {
      name: "timeline",
      group: "clip",
      title: (t) => t(`timeline.${editor.linkAction ?? "link"}`),
    },
  });
  // F2 as for a name anywhere in Windows; Shift+E as in Premiere.
  add("renameClip", () => editor.renameClip(editor.clipToRename), {
    keys: ["f2"],
    enabled: () => editor.clipToRename !== undefined,
    group: "clip",
  });
  add("toggleEnabled", () => editor.toggleEnabled(), {
    keys: ["shift+e"],
    enabled: () => editor.enableAction !== undefined,
    group: "clip",
  });
  // How fast clips go. R alone is a tool of Premiere for that, so the one that types it has Shift.
  const { speed } = editor;
  const hasSpeeds = () => speed.targets.length > 0;
  add("changeSpeed", () => speed.ask(), {
    keys: ["shift+r"],
    enabled: hasSpeeds,
    group: "speed",
  });
  add("reverse", () => speed.turnAround(), {
    enabled: hasSpeeds,
    selected: () => speed.reversed,
    group: "speed",
  });
  add("resetSpeed", () => speed.apply({ reset: true }), {
    enabled: () => speed.changes({ reset: true }),
    group: "speed",
  });
  add("freeze", () => speed.freeze("insert"), {
    keys: ["shift+f"],
    enabled: () => speed.canFreezeAt(),
    group: "speed",
  });
  add("freezeRest", () => speed.freeze("rest"), {
    enabled: () => speed.canFreezeAt(),
    group: "speed",
  });
  add("toggleLoop", () => speed.toggleLoop(), {
    enabled: () => speed.looping !== undefined,
    selected: () => speed.looping === true,
    group: "speed",
  });
  // While something in a scene is selected, all of its clip is not what people mean: what was
  // changed on that goes, and the clip stays. The menu says what it does now.
  actions.register({
    id: "timeline.delete",
    title: (t) => t("timeline.command", { action: t("timeline.action.delete") }),
    run: () => {
      if (hasKeys()) keys.deleteSelected();
      else if (inScene?.described) inScene.reset();
      else editor.deleteSelection();
    },
    keys: ["delete", "backspace"],
    scope: "timeline",
    enabled: () => hasKeys() || (inScene?.described ? inScene.canReset : editor.canChangeSelection),
    menu: {
      ...placeOf("remove"),
      title: (t) => {
        const object = hasKeys() ? undefined : inScene?.described;
        if (!object) return t("timeline.action.delete");
        const name = objectNameOf(object);
        return t("overlay.reset", { object: name, interpolation: { escapeValue: false } });
      },
    },
  });
  // Premiere closes what goes with Shift+Delete; on a Mac keyboard that is Shift+Backspace.
  add("rippleDelete", () => editor.rippleDelete(), {
    keys: ["shift+delete", "shift+backspace"],
    enabled: () => !hasKeys() && !inScene?.described && editor.canRippleDelete,
    group: "remove",
  });
  // Lift and extract between in and out, with the keys of Premiere.
  add("lift", () => editor.lift(), { keys: [";"], enabled: () => editor.canLift, group: "marked" });
  add("extract", () => editor.extract(), {
    keys: ["'"],
    enabled: () => editor.canLift,
    group: "marked",
  });
  // Ripple trims to the playhead, Q and W as in Premiere.
  add("rippleTrimStart", () => editor.rippleTrimToPlayhead("start"), {
    keys: ["q"],
    enabled: () => editor.canRippleTrim,
    group: "trim",
  });
  add("rippleTrimEnd", () => editor.rippleTrimToPlayhead("end"), {
    keys: ["w"],
    enabled: () => editor.canRippleTrim,
    group: "trim",
  });
  add("selectAll", () => editor.selectAll(), { keys: ["mod+a"], group: "remove" });
  // What Escape does on the timeline, with the key of Premiere.
  add(
    "deselect",
    () => {
      if (hasKeys()) keys.clearSelection();
      else editor.clearSelection();
    },
    { keys: ["mod+shift+a"], enabled: whileSelected, group: "remove" },
  );
  add("toggleProperties", toggleProperties, { keys: ["u"], enabled: hasSelection, group: "clip" });
  add("toolSelect", () => editor.setTool("select"), {
    keys: ["v"],
    selected: () => editor.getSnapshot().tool === "select",
    group: "tools",
  });
  add("toolRazor", () => editor.setTool("razor"), {
    keys: ["c"],
    selected: () => editor.getSnapshot().tool === "razor",
    group: "tools",
  });
  add("toolRipple", () => editor.setTool("ripple"), {
    keys: ["b"],
    selected: () => editor.getSnapshot().tool === "ripple",
    group: "tools",
  });
  // Roll and slip with the keys of Premiere. Its key for slide is U, which shows properties here:
  // Shift+Y goes with slip.
  add("toolRoll", () => editor.setTool("roll"), {
    keys: ["n"],
    selected: () => editor.getSnapshot().tool === "roll",
    group: "tools",
  });
  add("toolSlip", () => editor.setTool("slip"), {
    keys: ["y"],
    selected: () => editor.getSnapshot().tool === "slip",
    group: "tools",
  });
  add("toolSlide", () => editor.setTool("slide"), {
    keys: ["shift+y"],
    selected: () => editor.getSnapshot().tool === "slide",
    group: "tools",
  });
  add("toggleSnapping", () => editor.toggleSnapping(), { keys: ["s"], group: "switches" });
  // O is for the out, as in Premiere, which has no such switch. People can give it a key.
  add("toggleOverwriting", () => editor.toggleOverwriting(), { group: "switches" });
  add("toggleInserting", () => editor.toggleInserting(), { group: "switches" });
  add("toggleMultiSelecting", () => editor.toggleMultiSelecting(), { group: "switches" });

  add("zoomIn", () => editor.zoomIn(), { keys: ["="], repeats: true, group: "zoom" });
  add("zoomOut", () => editor.zoomOut(), { keys: ["-"], repeats: true, group: "zoom" });
  add("zoomToFit", () => editor.zoomToFit(), { keys: ["\\"], group: "zoom" });
  add("rowsTaller", () => editor.rowsTaller(), { keys: ["shift+="], repeats: true, group: "rows" });
  add("rowsShorter", () => editor.rowsShorter(), {
    keys: ["shift+-"],
    repeats: true,
    group: "rows",
  });

  // Space and J, K and L are for playing wherever people are, as are in and out.
  const everywhere = (
    id: TimelineAction,
    run: () => void,
    extra: Pick<Action, "keys" | "enabled" | "release" | "repeats" | "selected"> = {},
    group: MenuGroup = "play",
  ) =>
    actions.register({
      id: `timeline.${id}`,
      title: (t) => t("timeline.command", { action: t(`timeline.action.${id}`) }),
      run,
      enabled: hasTimeline,
      menu: { ...placeOf(group), title: (t) => t(`timeline.action.${id}`) },
      ...extra,
    });
  actions.register({
    id: "timeline.play",
    title: (t) => t("timeline.action.play"),
    run: () => editor.togglePlayback(),
    keys: ["space"],
    enabled: hasTimeline,
    menu: { ...placeOf("play") },
  });
  const { shuttle } = editor;
  everywhere("shuttleBackward", () => shuttle.backward(), {
    keys: ["j"],
    release: () => shuttle.backwardUp(),
  });
  everywhere("shuttleStop", () => shuttle.stop(), {
    keys: ["k"],
    release: () => shuttle.stopUp(),
  });
  everywhere("shuttleForward", () => shuttle.forward(), {
    keys: ["l"],
    release: () => shuttle.forwardUp(),
  });
  everywhere("playInToOut", () => editor.playInToOut(), { keys: ["mod+shift+space"] });

  // How the views go along with the playhead: wherever people are, as playing is. No keys, as in
  // Premiere; people can give them some. The way stays ticked while following is off.
  const follow = () => editor.getSnapshot().follow;
  everywhere(
    "toggleFollow",
    () => editor.toggleFollow(),
    { selected: () => follow().on },
    "follow",
  );
  everywhere(
    "followPage",
    () => editor.setFollowMode("page"),
    { selected: () => follow().mode === "page" },
    "follow",
  );
  everywhere(
    "followCenter",
    () => editor.setFollowMode("center"),
    { selected: () => follow().mode === "center" },
    "follow",
  );

  // What is chosen in the assets tab goes in, or over what is there, at the in or the playhead,
  // with the keys of Premiere: wherever people are, as with in and out.
  const hasChosen = () => hasTimeline() && editor.hasChosenMedia;
  everywhere(
    "insertChosen",
    () => editor.putChosen("insert"),
    { keys: [","], enabled: hasChosen },
    "chosen",
  );
  everywhere(
    "overwriteChosen",
    () => editor.putChosen("overwrite"),
    { keys: ["."], enabled: hasChosen },
    "chosen",
  );

  const hasIn = () => hasTimeline() && editor.marks.in !== undefined;
  const hasOut = () => hasTimeline() && editor.marks.out !== undefined;
  everywhere("markIn", () => editor.markIn(), { keys: ["i"] }, "marks");
  everywhere("markOut", () => editor.markOut(), { keys: ["o"] }, "marks");
  everywhere("markClip", () => editor.markClip(), { keys: ["x"] }, "marks");
  everywhere("goToIn", () => editor.goToIn(), { keys: ["shift+i"], enabled: hasIn }, "goToMarks");
  everywhere(
    "goToOut",
    () => editor.goToOut(),
    { keys: ["shift+o"], enabled: hasOut },
    "goToMarks",
  );
  // Premiere clears one end with Ctrl+Shift+I and Ctrl+Shift+O, which Chrome keeps for itself.
  everywhere("clearIn", () => editor.clearIn(), { enabled: hasIn }, "marks");
  everywhere("clearOut", () => editor.clearOut(), { enabled: hasOut }, "marks");
  everywhere(
    "clearMarks",
    () => editor.clearMarks(),
    { keys: ["mod+shift+x"], enabled: () => hasTimeline() && editor.hasMarks },
    "marks",
  );
  // Markers, as in Premiere, but for the previous one: Ctrl+Shift+M opens the problems, as in VS
  // Code, and Chrome may keep it for switching people.
  everywhere("addMarker", () => editor.addMarker(), { keys: ["m"] }, "markers");
  everywhere(
    "nextMarker",
    () => editor.goToMarker(1),
    { keys: ["shift+m"], enabled: () => editor.hasMarkerFrom(1) },
    "markers",
  );
  everywhere(
    "previousMarker",
    () => editor.goToMarker(-1),
    { keys: ["alt+shift+m"], enabled: () => editor.hasMarkerFrom(-1) },
    "markers",
  );
  everywhere(
    "clearMarkersHere",
    () => editor.clearMarkersHere(),
    { keys: ["mod+alt+m"], enabled: () => editor.hasMarkerHere },
    "markers",
  );
  // Editors without sections have no key for it to follow.
  everywhere(
    "splitSection",
    () => editor.splitSectionAtPlayhead(),
    { enabled: () => editor.canSplitSection },
    "sections",
  );
  for (const [id, by, key] of [
    ["previousFrame", -1, "left"],
    ["nextFrame", 1, "right"],
  ] as const) {
    actions.register({
      id: `preview.${id}`,
      title: (t) => t("timeline.previewCommand", { action: t(`timeline.action.${id}`) }),
      run: () => editor.stepFrames(by),
      keys: [key],
      scope: "preview",
      repeats: true,
      enabled: hasTimeline,
    });
  }
  // Selected keys move by frames. Without any, the playhead does.
  const step = (frames: number) => () => {
    if (keys.canChangeSelection) keys.nudge(frames);
    else editor.stepFrames(frames);
  };
  add("previousFrame", step(-1), { keys: ["left"], repeats: true });
  add("nextFrame", step(1), { keys: ["right"], repeats: true });
  add("backFiveFrames", step(-5), { keys: ["shift+left"], repeats: true });
  add("forwardFiveFrames", step(5), { keys: ["shift+right"], repeats: true });
  add("previousEdit", () => editor.jumpToEdit(-1), { keys: ["up"], repeats: true });
  add("nextEdit", () => editor.jumpToEdit(1), { keys: ["down"], repeats: true });
  add("start", () => editor.seekToStart(), { keys: ["home"] });
  add("end", () => editor.seekToEnd(), { keys: ["end"] });
}
