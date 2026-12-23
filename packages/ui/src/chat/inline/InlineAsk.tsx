import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWorkbench } from "../../app/context.ts";
import { AskBox } from "./AskBox.tsx";
import { AskLine } from "./AskLine.tsx";
import type { AnchorOf, Ask, InlineAsks, OpenBox } from "./asks.ts";
import { insideOf, placeBeside, placeInside, type Anchor, type Box, type Size } from "./place.ts";

/** Between a line and the one it makes room for. */
const APART = 4;
/** What nothing tells of, such as a tab getting wider: looked at again this often. */
const AGAIN_MS = 400;
/** The dot sits on the corner of what it is about. */
const DOT = 18;

/** Tells of the size of elements that come and go. */
function watchSizes() {
  const listeners = new Set<() => void>();
  const observer = new ResizeObserver(() => {
    for (const listener of listeners) listener();
  });
  return {
    watch: (element: Element) => observer.observe(element),
    unwatch: (element: Element) => observer.unobserve(element),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

interface Held {
  readonly elements: ReadonlyMap<string, HTMLElement>;
  /**
   * Where what each is about was last, for one whose object is gone, and where the box stays: what
   * the box sent goes on from there, since it has the same anchor.
   */
  readonly last: WeakMap<AnchorOf, Anchor>;
  readonly box: OpenBox | undefined;
  readonly lines: readonly Ask[];
}

/** Under the ones that are there, or over them where the window ends: never on them. */
function clearOf(
  taken: readonly Box[],
  wanted: { readonly left: number; readonly top: number },
  size: Size,
  window: Size,
): { readonly left: number; readonly top: number } {
  let at = wanted;
  for (let tries = 0; tries <= taken.length; tries += 1) {
    const on = taken.find((each) => insideOf({ ...at, ...size }, each));
    if (!on) break;
    const under = on.top + on.height + APART;
    const over = on.top - size.height - APART;
    at = { left: at.left, top: under + size.height > window.height ? over : under };
  }
  return at;
}

/** Puts the box and the lines beside what they are about, as that is now. */
function placeAll(asks: InlineAsks, { elements, last, box, lines }: Held): void {
  const window = { width: innerWidth, height: innerHeight };
  const taken: Box[] = [];
  if (box) {
    const id = `box ${box.opened}`;
    const element = elements.get(id);
    const now = box.anchor();
    if (now && !now.away) last.set(box.anchor, now);
    const anchor = last.get(box.anchor) ?? now;
    if (element) {
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      // Nowhere to be seen, as in a tab that is closed: in the middle of the window.
      const middle = { left: (window.width - size.width) / 2, top: window.height / 3 };
      const at = anchor ? placeBeside(anchor, size, window) : middle;
      element.style.left = `${at.left}px`;
      element.style.top = `${at.top}px`;
      element.style.visibility = "visible";
      taken.push({ ...at, ...size });
    }
  }
  for (const ask of lines) {
    const element = elements.get(ask.id);
    if (!element) continue;
    const now = ask.anchor();
    if (now && !now.away) last.set(ask.anchor, now);
    const anchor = (now && !now.away) || asks.isAdrift(ask) ? last.get(ask.anchor) : undefined;
    element.style.visibility = anchor ? "visible" : "hidden";
    if (!anchor) continue;
    const size = { width: element.offsetWidth, height: element.offsetHeight };
    // In the row of a list what it is about is all there is.
    let at = placeInside(anchor, size);
    if (!at && ask.folded) {
      // On its corner, and never before where it starts: what is short has it at its start.
      const corner = Math.min(anchor.left + anchor.width - DOT + 5, window.width - DOT);
      at = { left: Math.max(anchor.left, corner), top: Math.max(0, anchor.top - 5) };
    }
    at = clearOf(taken, at ?? placeBeside(anchor, size, window), size, window);
    taken.push({ ...at, ...size });
    element.style.left = `${at.left}px`;
    element.style.top = `${at.top}px`;
  }
}

/**
 * What AI has beside the things of the editor: the box people write in, and the lines of what they
 * sent from it. Each stays beside what it is about as the timeline scrolls, a list moves or a tab
 * changes size; a line whose object is out of sight hides with it, the box people write in stays
 * where it was.
 */
export function InlineAsk() {
  const workbench = useWorkbench();
  const { box, asks: all } = useSyncExternalStore(
    workbench.asks.subscribe,
    workbench.asks.getSnapshot,
  );
  const [elements] = useState(() => new Map<string, HTMLElement>());
  // Their own size changes with what is written in them.
  const [sizes] = useState(watchSizes);
  // Beside what the box is open for there is the box alone.
  const lines = all.filter((ask) => ask.target.key !== box?.target.key);
  const held = useRef<Held>({ elements, last: new WeakMap(), box, lines });
  const boxId = box && `box ${box.opened}`;

  useLayoutEffect(() => {
    const { last } = held.current;
    held.current = { elements, last, box, lines };
    placeAll(workbench.asks, held.current);
  });

  const any = box !== undefined || lines.length > 0;
  useLayoutEffect(() => {
    if (!any) return;
    const { asks, layout, timeline } = workbench;
    let frame: number | undefined;
    const soon = () => {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        placeAll(asks, held.current);
      });
    };
    const stops = [
      sizes.subscribe(soon),
      timeline.subscribeView(soon),
      timeline.subscribe(soon),
      layout.subscribe(soon),
    ];
    window.addEventListener("resize", soon);
    window.addEventListener("scroll", soon, true);
    const timer = setInterval(() => {
      // One whose object is gone goes too.
      asks.refresh();
      soon();
    }, AGAIN_MS);
    return () => {
      for (const stop of stops) stop();
      window.removeEventListener("resize", soon);
      window.removeEventListener("scroll", soon, true);
      clearInterval(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [any, sizes, workbench]);

  const refOf = (id: string) => (element: HTMLElement | null) => {
    const before = elements.get(id);
    if (before) sizes.unwatch(before);
    if (element) {
      elements.set(id, element);
      sizes.watch(element);
    } else elements.delete(id);
  };

  return (
    <>
      {box && boxId !== undefined && <AskBox key={boxId} box={box} hold={refOf(boxId)} />}
      {lines.map((ask) => (
        <AskLine key={ask.id} ask={ask} hold={refOf(ask.id)} />
      ))}
    </>
  );
}
