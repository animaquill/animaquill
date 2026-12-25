import type { PropertySpec } from "@animaquill/schema";
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { AiGroupDot } from "../app/AiDot.tsx";
import { useWorkbench } from "../app/context.ts";
import { LineRow } from "./LineRow.tsx";
import { useTranslation } from "react-i18next";
import { linesOf, type LinePart } from "./lines.ts";
import { groupOf } from "./names.ts";
import styles from "./PropertiesPanel.module.css";
import type { PropertyRows } from "./rows.ts";
import { SectionHeading, useFolded, useUnfold } from "./SectionHeading.tsx";

/** How tall a row is, for what is not on screen yet. A row that says more is taller. */
const ROW_HEIGHT = 25;
const HEADING_HEIGHT = 28;
/** How far from the screen a section starts to show what it has, so that scrolling finds it there. */
const NEAR_SCREEN = "600px 0px";

/**
 * Whether something is on the screen or close to it. A tab that does not show is nowhere near it,
 * so what is in it stops following the playhead.
 */
function useNearScreen(ref: RefObject<HTMLElement | null>, eager: boolean): boolean {
  const [near, setNear] = useState(eager);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const root = element.closest<HTMLElement>("[data-scroll]");
    const observer = new IntersectionObserver(
      // Several can come at once, as when its tab comes up right away: the last is how it is now.
      (entries) => setNear(entries.at(-1)?.isIntersecting === true),
      { root, rootMargin: NEAR_SCREEN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

/** Scrolls to the top of a group, unless all of it is on the screen. */
function bringIntoView(section: HTMLElement): void {
  const scroll = section.closest<HTMLElement>("[data-scroll]");
  if (!scroll) return;
  const all = scroll.getBoundingClientRect();
  const { top, bottom } = section.getBoundingClientRect();
  if (top < all.top || bottom > all.bottom) scroll.scrollTop += top - all.top;
}

/**
 * Opens a group and brings it into view when something elsewhere asks for it, see `FieldFocus`:
 * people clicked on what it is about.
 */
function useAskedFor(
  ref: RefObject<HTMLElement | null>,
  clip: string | undefined,
  fold: string | undefined,
): void {
  const { fieldFocus } = useWorkbench();
  const unfold = useUnfold();
  const asked = useSyncExternalStore(
    fieldFocus.subscribe,
    () => clip !== undefined && fold !== undefined && fieldFocus.isSectionAsked(clip, fold),
  );
  useEffect(() => {
    if (!asked || fold === undefined) return;
    unfold([fold]);
    // Once it is open, and again once what is above has the height that it shows with.
    const show = () => ref.current && bringIntoView(ref.current);
    requestAnimationFrame(() => {
      show();
      requestAnimationFrame(show);
    });
    fieldFocus.done();
  }, [asked, fieldFocus, fold, ref, unfold]);
}

interface SectionProps {
  readonly rows: PropertyRows;
  /** What it shows, the same list for as long as nothing in it changed. */
  readonly parts: readonly LinePart[];
  readonly name: string | undefined;
  readonly eager: boolean;
  /** A group that folds up, by its id, see sections.ts. Without one it always shows. */
  readonly fold?: string | undefined;
  /** Marks what a caption says itself, where the rest is as its track says. */
  readonly ownMarks?: boolean;
}

/**
 * The properties of one object, or of one group of them. Only what is near the screen has rows: a
 * skeleton has hundreds of bones, and each row follows the playhead. A group that is folded up has
 * only its title, which says whether there are keys in it.
 */
export const Section = memo(function Section({
  rows,
  parts,
  name,
  eager,
  fold,
  ownMarks = false,
}: SectionProps) {
  const element = useRef<HTMLElement>(null);
  const heading = useRef<HTMLButtonElement>(null);
  const contentId = useId();
  // A field that somebody is in stays, also when they scroll away from it.
  const [focused, setFocused] = useState(false);
  const folded = useFolded(fold);
  const near = (useNearScreen(element, eager) || focused) && !folded;
  const { t } = useTranslation();
  // A section about one group is called as the group: once is enough.
  const lines = useMemo(
    () =>
      linesOf(parts).map((line) =>
        line.startsGroup !== undefined && groupOf(t, line.startsGroup) === name
          ? { ...line, startsGroup: undefined }
          : line,
      ),
    [parts, name, t],
  );
  const cells = useMemo(() => parts.flatMap((part) => part.cells), [parts]);
  useAskedFor(element, cells[0]?.clip, fold);
  const byClip = useMemo(() => {
    const specs = new Map<string, PropertySpec[]>();
    for (const { clip, spec } of cells) {
      const own = specs.get(clip);
      if (own) own.push(spec);
      else specs.set(clip, [spec]);
    }
    return [...specs];
  }, [cells]);
  // What it took when it showed, which is what it takes when it does not, so that nothing jumps.
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const shown = element.current;
    if (!near || !shown || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(shown.offsetHeight));
    observer.observe(shown);
    return () => observer.disconnect();
  }, [near]);
  // Folded up while somebody was in one of its fields: the keyboard stays here, on its title.
  useEffect(() => {
    if (folded && focused && !element.current?.contains(document.activeElement)) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [folded, focused]);
  const estimate = (name === undefined ? 0 : HEADING_HEIGHT) + lines.length * ROW_HEIGHT;
  return (
    <section
      ref={element}
      className={styles.object}
      {...(name !== undefined && { "aria-label": name })}
      data-section={fold}
      data-folded={folded || undefined}
      style={near || folded ? undefined : { height: height ?? estimate }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {name !== undefined &&
        (fold === undefined ? (
          <h3 className={styles.objectName}>{name}</h3>
        ) : (
          <SectionHeading
            ref={heading}
            id={fold}
            title={name}
            folded={folded}
            controls={contentId}
            keyed={
              folded ? () => byClip.some(([clip, specs]) => rows.keyed(clip, specs)) : undefined
            }
            subscribe={rows.subscribe}
          >
            {folded && <AiGroupDot cells={cells} />}
          </SectionHeading>
        ))}
      <div id={contentId} hidden={folded}>
        {near &&
          lines.map((line) => (
            <LineRow key={line.parts[0].spec.path} rows={rows} line={line} ownMarks={ownMarks} />
          ))}
      </div>
    </section>
  );
});
