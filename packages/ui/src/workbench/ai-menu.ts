import type { MenuItem } from "../parts/Menu.tsx";
import { useLayoutEffect, type RefObject } from "react";
import { useWorkbench } from "../app/context.ts";
import { anchorFor, noteStage, stageBox, type Point } from "../chat/inline/anchors.ts";
import { fixing, lineId, type AnchorOf } from "../chat/inline/asks.ts";
import { followClipDrags } from "../chat/inline/clip-drag.ts";
import type { Box } from "../chat/inline/place.ts";
import {
  fixMessage,
  targetOf,
  type AskContext,
  type AskProperty,
  type AskSubject,
  type AskTarget,
} from "../chat/inline/targets.ts";
import type { ChatRef } from "../chat/refs.ts";
import { parseProjectResourceId, type ProjectItem } from "../resources/project-resources.ts";
import type { ListedProblem } from "../problems/list.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { Workbench } from "./workbench.ts";

/**
 * AI where people work: what every menu of the editor has of it, and what `Ctrl+I` and "加入聊天" are
 * about now. Each panel says what its menu is about in one line and gets the same two items; what an
 * object is called, where the box goes and what AI gets is here and in `chat/inline`.
 */

const contextOf = (workbench: Workbench): AskContext | undefined => {
  const state = workbench.session.store?.getState();
  return state && { t: workbench.t, state, model: workbench.timeline.model };
};

const targetIn = (workbench: Workbench, subject: AskSubject): AskTarget | undefined => {
  const context = contextOf(workbench);
  return context && targetOf(context, subject);
};

const refsIn = (target: AskTarget): readonly ChatRef[] =>
  target.about.flatMap(({ ref }) => (ref ? [ref] : []));

/** Opens the box beside a subject, which people pointed at with the mouse where `pointed` says. */
export function askAbout(workbench: Workbench, subject: AskSubject, pointed?: Point): boolean {
  const target = targetIn(workbench, subject);
  if (!target) return false;
  workbench.asks.open(target, anchorFor(workbench, subject, pointed));
  return true;
}

/**
 * Opens the box about blocks made elsewhere, such as of an element of the picture, beside where they
 * are: a box in the window, or what says where it is now.
 */
export function askAboutRefs(
  workbench: Workbench,
  refs: readonly ChatRef[],
  anchor: Box | AnchorOf,
): boolean {
  const target = targetIn(workbench, { kind: "refs", refs });
  if (!target) return false;
  workbench.asks.open(target, typeof anchor === "function" ? anchor : () => anchor);
  return true;
}

/**
 * Asks AI to fix problems, right away: what is wrong says all there is to say. Those it is at
 * already do not go again; where all are, what they still wait for opens.
 */
export function fixProblems(workbench: Workbench, all: readonly ListedProblem[]): void {
  const { asks } = workbench.asks.getSnapshot();
  const going = fixing(asks);
  const problems = all.filter(({ id }) => !going.has(id));
  if (problems.length === 0) {
    const waits = asks.find(
      ({ stage, target: { fixes } }) =>
        stage.kind === "setup" && all.some(({ id }) => fixes?.includes(id)),
    );
    if (waits) workbench.asks.setUpAgain(waits.id);
    return;
  }
  const subject = { kind: "problems", problems } as const;
  const target = targetIn(workbench, subject);
  if (!target) return;
  const message = fixMessage(workbench.t, target.about);
  workbench.asks.sendNow(target, anchorFor(workbench, subject, undefined), message);
}

/** Where the mouse opened the last menu: what is about something long goes by it. */
let menuAt: Point | undefined;
if (typeof window !== "undefined") {
  window.addEventListener(
    "contextmenu",
    ({ clientX, clientY, button }) => {
      menuAt = button === 2 ? { x: clientX, y: clientY } : undefined;
    },
    true,
  );
}

/**
 * The first group of the menu of something: AI does something about it, in a box beside it, or it
 * goes into the chat as a block. Empty where there is nothing to say, as of what was deleted.
 */
export function aiGroup(
  workbench: Workbench,
  subject: AskSubject | undefined,
  pointed = menuAt,
): readonly MenuItem[] {
  const target = subject && targetIn(workbench, subject);
  if (!subject || !target) return [];
  return itemsFor(workbench, target, () => askAbout(workbench, subject, pointed));
}

/** The same for blocks made elsewhere, see `askAboutRefs`. */
export function aiGroupOf(
  workbench: Workbench,
  refs: readonly ChatRef[],
  anchor: Box | AnchorOf,
): readonly MenuItem[] {
  const target = targetIn(workbench, { kind: "refs", refs });
  if (!target) return [];
  return itemsFor(workbench, target, () => askAboutRefs(workbench, refs, anchor));
}

function itemsFor(workbench: Workbench, target: AskTarget, ask: () => void): readonly MenuItem[] {
  const { t } = workbench;
  const shortcut = workbench.keysOf("chat.askHere");
  return [
    {
      id: "askAi",
      label: t(`chat.inline.menu.${target.verb}`),
      run: ask,
      ...(shortcut !== undefined && { shortcut }),
    },
    {
      id: "addToChat",
      label: t("chat.inline.menu.toChat"),
      run: () => workbench.addToChat(refsIn(target)),
    },
  ];
}

/** `aiGroup` before the other groups of a menu; as they are where it has nothing. */
export function withAi(
  workbench: Workbench,
  subject: AskSubject | undefined,
  groups: readonly (readonly MenuItem[])[],
  pointed?: Point,
): readonly (readonly MenuItem[])[] {
  const ai = aiGroup(workbench, subject, pointed);
  return ai.length > 0 ? [ai, ...groups] : groups;
}

/** A resource of the project as what AI can be asked about; built-in ones are none. */
export const aboutItem = (item: ProjectItem | undefined): AskSubject | undefined =>
  item && { kind: item.kind, id: item.id };

/** The properties of a row as what AI can be asked about. */
export function aboutProperties(all: readonly AskProperty[]): AskSubject | undefined {
  const [first, ...also] = all;
  return first && { kind: "property", ...first, ...(also.length > 0 && { also }) };
}

/** For the element of a row of properties: what `Ctrl+I` in it is about, and where the box goes. */
export function asksProperties(all: readonly AskProperty[]) {
  const [first] = all;
  return {
    ...(first && { "data-ask-property": `${first.clip} ${first.path}` }),
    ...(all.length > 1 && { "data-ask-all": JSON.stringify(all) }),
  };
}

/** What lies over the tabs and has the focus for a moment, which was somewhere in them. */
const OVER = '[role="dialog"], [role="menu"], [role="menubar"], [data-testid^="ask-"]';

/** Where the focus was last apart from there: what people are on while such a thing is open. */
let lastFocus: Element | undefined;
if (typeof window !== "undefined") {
  window.addEventListener(
    "focusin",
    ({ target }) => {
      if (target instanceof Element && !target.closest(OVER)) lastFocus = target;
    },
    true,
  );
}

function focusNow(): Element | null {
  const active = document.activeElement;
  if (!active?.closest(OVER)) return active;
  return lastFocus?.isConnected ? lastFocus : null;
}

/** What an element people are on says it is about: a property, a problem, a resource. */
function subjectAt(workbench: Workbench, element: Element | null): AskSubject | undefined {
  const property = element?.closest("[data-ask-property]");
  if (property) {
    const [clip = "", ...path] = (property.getAttribute("data-ask-property") ?? "").split(" ");
    const all = property.getAttribute("data-ask-all");
    if (all !== null) return aboutProperties(JSON.parse(all) as readonly AskProperty[]);
    const name = property.getAttribute("aria-label") ?? path.join(" ");
    return { kind: "property", clip, path: path.join(" "), name };
  }
  const row = element?.closest("[data-problem]")?.getAttribute("data-problem");
  const problem = workbench.problems.getSnapshot().problems.find(({ id }) => id === row);
  if (problem) return { kind: "problems", problems: [problem] };
  // Of the project, in the tab of the assets; built-in ones are nothing to change.
  const resource = element?.closest("[data-resource]")?.getAttribute("data-resource");
  const found = resource ? parseProjectResourceId(resource) : undefined;
  return found && { kind: found.kind, id: found.id };
}

/** What is selected on the timeline instead of clips, or the part between in and out. */
function onTimeline(editor: TimelineEditor): AskSubject | undefined {
  const { selection, marker, track } = editor.getSnapshot();
  if (selection.size > 0) return { kind: "clips", ids: [...selection] };
  if (marker !== undefined) return { kind: "marker", id: marker };
  if (track !== undefined) return { kind: "track", id: track };
  const span = editor.hasMarks ? editor.markedSpan : undefined;
  return span && { kind: "range", ...span };
}

/**
 * What people are on now, for the keys: what has the focus or is selected in the tab in use, else
 * what they selected last anywhere, else the moment of the playhead.
 */
export function subjectNow(workbench: Workbench): AskSubject | undefined {
  const { timeline, keyframes, code, files, library, pointing, layout } = workbench;
  const focused = subjectAt(workbench, focusNow());
  if (focused) return focused;
  const active = layout.getSnapshot().active;
  const lines = code.selectedLines;
  if (active === "code" && lines) return { kind: "file", ...lines };
  const file = code.getSnapshot().active;
  if (active === "code" && file !== undefined) return { kind: "file", path: file };
  if (active === "files") {
    const { selected } = files.getSnapshot();
    const state = workbench.session.store?.getState();
    if (selected !== undefined && state?.files[selected] !== undefined)
      return { kind: "file", path: selected };
  }
  const { from } = pointing.getSnapshot();
  const keys = [...keyframes.getSnapshot().selection];
  if ((active === "timeline" || active === "keyframes") && keys.length > 0) {
    return { kind: "keys", keys };
  }
  if (active !== "assets" && active !== "code" && active !== "chat") {
    const there = onTimeline(timeline);
    if (there) return there;
  }
  if (from === "keys" && keys.length > 0) return { kind: "keys", keys };
  if (from === "lines" && lines) return { kind: "file", ...lines };
  if (from === "resource") {
    const { selected } = library.getSnapshot();
    const found = selected === undefined ? undefined : parseProjectResourceId(selected);
    if (found) return { kind: found.kind, id: found.id };
  }
  const { model } = timeline;
  return (
    onTimeline(timeline) ?? (model && { kind: "place", seconds: timeline.frame / model.rate.fps })
  );
}

/** What is selected now, as blocks, for the box to take in too; nothing where nothing is. */
export function selectedNow(workbench: Workbench): AskTarget | undefined {
  const subject = subjectNow(workbench);
  return subject && subject.kind !== "place" ? targetIn(workbench, subject) : undefined;
}

/**
 * Puts the focus in what AI said beside an object, for the keys: beside what people are on, else the
 * newest. Where it is out of sight, the chat has it.
 */
export function goToAnswer(workbench: Workbench): void {
  const { asks } = workbench.asks.getSnapshot();
  const subject = subjectNow(workbench);
  const key = subject && targetIn(workbench, subject)?.key;
  const ask = asks.findLast(({ target }) => target.key === key) ?? asks.at(-1);
  if (!ask) return;
  workbench.asks.fold(ask.id, false);
  setTimeout(() => {
    const line = document.getElementById(lineId(ask.id));
    line?.querySelector("button")?.focus();
    if (!line?.contains(document.activeElement)) workbench.showChat(ask.chat);
  });
}

interface MenuPlace {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly groups: readonly (readonly MenuItem[])[];
}

/** What is at a place of the stage of the timeline. */
function subjectOnStage(editor: TimelineEditor, x: number, y: number): AskSubject | undefined {
  const { model } = editor;
  if (!model) return undefined;
  const seconds = Math.max(0, editor.timeAt(x));
  // Over the stage is the band of the sections.
  if (y < 0) {
    const section = model.sections.find(({ start, end }) => seconds >= start && seconds < end);
    return section && { kind: "section", id: section.id };
  }
  const hit = editor.hitAt({ x, y, shift: false, alt: false, mod: false });
  if (hit.kind === "marker") return { kind: "marker", id: hit.box.id };
  if (hit.kind === "clip") {
    const { selection } = editor.getSnapshot();
    const ids = selection.has(hit.box.id) ? [...selection] : [hit.box.id];
    return { kind: "clips", ids };
  }
  if (hit.kind === "join") {
    const { from, to } = hit.join.join;
    return { kind: "clips", ids: [from, to].filter((id) => id !== undefined) };
  }
  if (hit.kind === "marks" || hit.kind === "ruler" || hit.kind === "end") {
    const span = editor.hasMarks ? editor.markedSpan : undefined;
    if (span && (hit.kind === "marks" || (seconds >= span.from && seconds <= span.to))) {
      return { kind: "range", ...span };
    }
  }
  const track = hit.kind === "lane" && !hit.row.gone ? hit.row.id : undefined;
  return { kind: "place", seconds, track };
}

/**
 * The menus of the stage of the timeline and of the band over it, with what AI does there first:
 * what they are about is what is where they open. One with nothing in it at all does not open.
 */
export function useStageMenu<Place extends MenuPlace>(
  editor: TimelineEditor,
  stage: RefObject<HTMLElement | null>,
  show: (place: Place | MenuPlace) => void,
): (place: MenuPlace) => void {
  const workbench = useWorkbench();
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const stops = [noteStage(element), followClipDrags(editor, element)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [editor, stage]);
  return (place) => {
    const box = stageBox();
    const subject = box && subjectOnStage(editor, place.x - box.left, place.y - box.top);
    const groups = withAi(workbench, subject, place.groups, { x: place.x, y: place.y });
    if (groups.some((group) => group.length > 0)) show({ ...place, groups });
  };
}
