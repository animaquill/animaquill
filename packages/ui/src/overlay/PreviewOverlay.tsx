import type { TFunction } from "i18next";
import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { aiMarkOf, aiText } from "../workbench/ai-words.ts";
import type { Grip, Side } from "./editor.ts";
import type { BoxSide, OverlayPointer } from "./gestures.ts";
import { outlinedIn, paintOverlay, readOverlayTheme, type OverlayTheme } from "./paint.ts";
import { boundsOf, elementOf, framedBy } from "./pick.ts";
import { usePreviewMenu } from "./PreviewMenu.tsx";
import { TextTypingLayer } from "./TextTypingLayer.tsx";
import { typesOnEnter } from "../text/enter.ts";
import styles from "./PreviewOverlay.module.css";

/** How large the stand-in of a handle is in the list, for whoever reads the page instead of seeing it. */
const STAND_IN = 10;

function pointerOf(event: MouseEvent, element: HTMLElement): OverlayPointer {
  const box = element.getBoundingClientRect();
  return {
    x: event.clientX - box.left,
    y: event.clientY - box.top,
    shift: event.shiftKey,
    alt: event.altKey,
  };
}

type Corner = Extract<Side, "nw" | "ne" | "se" | "sw">;

/** What a handle is called, for people who cannot see it, and for tests. */
function nameOf(t: TFunction, grip: Grip): string {
  switch (grip.role) {
    case "scale":
      return t(`overlay.grip.scale.${grip.detail as Side}`);
    case "scaleAll":
      return t(`overlay.grip.scaleAll.${grip.detail as Corner}`);
    case "rotateAll":
      return t("overlay.grip.rotateAll");
    case "stretch":
      return t(`overlay.grip.stretch.${grip.detail as BoxSide}`);
    case "width":
      return t(`overlay.grip.width.${grip.detail as "e" | "w"}`);
    case "key":
      return t("overlay.grip.key", { time: grip.detail });
    case "object": {
      const plain = { interpolation: { escapeValue: false } };
      const does = t(`overlay.grip.object.${grip.does ?? "move"}`, {
        object: grip.object,
        ...plain,
      });
      if (grip.detail === "") return does;
      return t("overlay.grip.object.one", { does, handle: grip.detail, ...plain });
    }
    case "rotate":
      return t("overlay.grip.rotate");
    case "anchor":
      return t("overlay.grip.anchor");
  }
}

/** What a handle does, while the pointer is on it. */
function usageOf(t: TFunction, { role, does, isUniform }: Grip): string {
  if (role !== "object") return t(`overlay.usage.${role}`);
  if (does === "scale" && !isUniform) return t("overlay.usage.object.scaleBoth");
  return t(`overlay.usage.object.${does ?? "move"}`);
}

/**
 * The handles over the picture. The compositor frame below takes no pointer, so everything people do
 * on the picture lands here, on the editor's side of the sandbox.
 */
export function PreviewOverlay() {
  const workbench = useWorkbench();
  const { overlay, input, typing } = workbench;
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(overlay.subscribe, overlay.getSnapshot);
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const previewMenu = usePreviewMenu(canvas);
  const painted = useRef<{ theme: OverlayTheme; ratio: number } | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);

  const paint = () => {
    frame.current = undefined;
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    painted.current ??= { theme: readOverlayTheme(element), ratio: devicePixelRatio };
    paintOverlay(context, painted.current.theme, overlay.getSnapshot(), painted.current.ratio);
  };

  useLayoutEffect(() => {
    const element = area.current;
    const drawing = canvas.current;
    if (!element || !drawing) return;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      const ratio = devicePixelRatio;
      drawing.width = Math.round(width * ratio);
      drawing.height = Math.round(height * ratio);
      drawing.style.width = `${width}px`;
      drawing.style.height = `${height}px`;
      painted.current = { theme: readOverlayTheme(drawing), ratio };
      overlay.setViewport(width, height);
      paint();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    // The ratio changes when the window moves to another screen, or with the browser's zoom.
    let stopRatio = () => {};
    const watchRatio = () => {
      stopRatio();
      const query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      const onChange = () => {
        measure();
        watchRatio();
      };
      query.addEventListener("change", onChange);
      stopRatio = () => query.removeEventListener("change", onChange);
    };
    watchRatio();
    return () => {
      stopRatio();
      observer.disconnect();
      overlay.cancel();
      overlay.setViewport(0, 0);
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    };
    // Painting reads what is there when it runs.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [overlay]);

  useLayoutEffect(() => {
    frame.current ??= requestAnimationFrame(paint);
  });

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    // Another finger is not there to drag: what the first one holds goes back.
    if (!event.isPrimary) overlay.cancel();
    if (event.button !== 0 || !event.isPrimary) return;
    const { currentTarget } = event;
    if (typing.getSnapshot()) {
      // A press beside the text ends typing, and the text stays selected with its handles.
      if (!typing.leave() || !overlay.isOver(pointerOf(event, currentTarget))) return;
    }
    // Before the focus goes: what is typed in a field is written first, and leaves its row.
    const anchors = overlay.inAnchorRow;
    currentTarget.focus({ preventScroll: true });
    currentTarget.setPointerCapture(event.pointerId);
    input.noticePointer(event.pointerType);
    overlay.setTouchInput(input.isTouch(event.pointerType));
    overlay.press(pointerOf(event, currentTarget), anchors);
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary) return;
    const { currentTarget } = event;
    const pointer = pointerOf(event, currentTarget);
    if (overlay.isDragging) {
      // The button came up somewhere this could not see it, for example in another window.
      if (event.buttons === 0) overlay.cancel();
      else overlay.drag(pointer);
      return;
    }
    currentTarget.style.cursor = overlay.hover(pointer);
    const { hovered, scene } = overlay.getSnapshot();
    const grip = scene.grips.find(({ id }) => id === hovered);
    currentTarget.title = grip ? `${nameOf(t, grip)}\n${usageOf(t, grip)}` : "";
  };

  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!overlay.isDragging && typesOnEnter(workbench, event)) {
      event.preventDefault();
      return;
    }
    if (event.key !== "Escape") return;
    if (!overlay.escape()) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const { scene } = snapshot;
  const target = scene.target;
  const targetBox = target && boundsOf(target.corners);
  const group = scene.marks.find((mark) => mark.kind === "group");
  const groupBox = group && boundsOf(group.corners);
  // What the pointer is on, unless it is in the list below anyway.
  const hovered = snapshot.dragging ?? snapshot.hovered;
  const element = elementOf(scene, hovered);
  const framed = element && scene.elements.includes(element) ? undefined : framedBy(scene, hovered);
  const framedBox = framed && framed.corners.length > 0 ? boundsOf(framed.corners) : undefined;
  return (
    <div
      ref={area}
      className={styles.overlay}
      // Which clips have an outline now, for the browser tests.
      data-outlined={outlinedIn(snapshot).join(" ")}
    >
      <canvas
        ref={canvas}
        className={styles.canvas}
        tabIndex={-1}
        aria-label={t("overlay.label")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => {
          if (event.button === 0 && event.isPrimary)
            overlay.release(pointerOf(event, event.currentTarget));
        }}
        onPointerCancel={() => overlay.cancel()}
        onLostPointerCapture={() => overlay.cancel()}
        onPointerLeave={() => overlay.leave()}
        onContextMenu={(event) => {
          event.preventDefault();
          previewMenu.open(event.clientX, event.clientY, pointerOf(event, event.currentTarget));
        }}
        onKeyDown={onKeyDown}
        onDoubleClick={(event) => overlay.doubleClick(pointerOf(event, event.currentTarget))}
      />
      <TextTypingLayer canvas={canvas} />
      {previewMenu.menu}
      {/* What is drawn, where it is drawn, for whoever reads the page. The pointer goes to the canvas. */}
      <ul className={styles.list} aria-label={t("overlay.list")}>
        {target && targetBox && (
          <li
            aria-label={t("overlay.box")}
            style={{
              left: targetBox.x,
              top: targetBox.y,
              width: targetBox.width,
              height: targetBox.height,
            }}
          />
        )}
        {groupBox && (
          <li
            aria-label={t("overlay.group")}
            style={{
              left: groupBox.x,
              top: groupBox.y,
              width: groupBox.width,
              height: groupBox.height,
            }}
          />
        )}
        {scene.marks.map((mark, index) => {
          if (mark.kind !== "ai") return null;
          const box = boundsOf(mark.corners);
          return (
            <li
              // Several can be about one clip, at elements of its scene.
              // oxlint-disable-next-line react/no-array-index-key -- see above
              key={`ai ${mark.mark.ref.id} ${index}`}
              {...aiMarkOf(t, mark.mark)}
              aria-label={aiText(t, mark.mark)}
              style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
            />
          );
        })}
        {scene.elements.map((one) => {
          const { clip, id, name, corners } = one;
          if (corners.length === 0) return null;
          const box = boundsOf(corners);
          return (
            <li
              key={`${clip} ${id}`}
              aria-label={t("overlay.element", { object: name })}
              aria-current={one === scene.focused || undefined}
              style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
            />
          );
        })}
        {framed && framedBox && (
          <li
            aria-label={t("overlay.element", {
              object: framed.name,
              interpolation: { escapeValue: false },
            })}
            style={{
              left: framedBox.x,
              top: framedBox.y,
              width: framedBox.width,
              height: framedBox.height,
            }}
          />
        )}
        {scene.grips.map((grip) => (
          <li
            key={grip.id}
            aria-label={nameOf(t, grip)}
            style={{
              left: grip.at.x - STAND_IN / 2,
              top: grip.at.y - STAND_IN / 2,
              width: STAND_IN,
              height: STAND_IN,
            }}
          />
        ))}
      </ul>
    </div>
  );
}
