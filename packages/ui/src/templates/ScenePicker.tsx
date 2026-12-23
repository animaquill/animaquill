import { Check, Search } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { templateOf } from "@animaquill/scene-kit";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { Segmented } from "../parts/Segmented.tsx";
import { verticalNeighbor } from "../resources/neighbor.ts";
import type { PickerRequest } from "./scene-templates.ts";
import TemplatePicture from "./TemplatePicture.tsx";
import { startTemplateDrag } from "./template-drag.ts";
import {
  BLANK,
  SCENE_TEMPLATES,
  groupName,
  groupsOf,
  pickable,
  templateOfClip,
} from "./templates.ts";
import { useIsTall } from "./use-shape.ts";
import styles from "./ScenePicker.module.css";

const GROUPS = groupsOf(SCENE_TEMPLATES);
const ALL = "all";

interface ScenePickerProps {
  readonly request: PickerRequest;
  /** Out of the way of a drag that began here, which goes on only as long as the panel is there. */
  readonly hidden: boolean;
}

/**
 * The panel to pick what a new scene looks like, or another look for one: every template with a
 * small picture that moves under the pointer or the keyboard. The keyboard stays in the search, as
 * in the command palette, and the arrows go through the pictures. A picture is also dragged to the
 * timeline from here, so nothing behind the panel is out of reach.
 */
export default function ScenePicker({ request, hidden }: ScenePickerProps) {
  const { sceneTemplates, timeline } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const tall = useIsTall();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string>(ALL);
  /** The arrows left the words and go through the pictures. */
  const inGrid = useRef(false);

  const { restyles } = request;
  const clip = restyles === undefined ? undefined : timeline.model?.boxes.get(restyles)?.clip;
  const now = templateOfClip(state, clip?.source)?.id;
  const [active, setActive] = useState<string | undefined>(now);

  const blank = restyles === undefined ? t("scenePicker.blank") : undefined;
  const shown = useMemo(
    () =>
      pickable(SCENE_TEMPLATES, {
        group: group === ALL ? undefined : group,
        query,
        blank,
        nameOf: (one) => groupName(t, one),
      }),
    [group, query, blank, t],
  );
  const at = Math.max(active === undefined ? 0 : shown.indexOf(active), 0);

  // A drag that nothing took: the panel is back, and so is the keyboard.
  useLayoutEffect(() => {
    if (!hidden) input.current?.focus();
  }, [hidden]);
  // Back where it was, before what was picked takes the keyboard to its own words.
  useLayoutEffect(() => () => before?.focus({ preventScroll: true }), [before]);

  const options = () => [
    ...(panel.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
  ];
  const go = (index: number) => {
    const next = Math.min(Math.max(index, 0), shown.length - 1);
    inGrid.current = true;
    setActive(shown[next]);
    options()[next]?.scrollIntoView({ block: "nearest" });
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const handled = (run: () => void) => {
      event.preventDefault();
      run();
    };
    const across = inGrid.current || query === "";
    const picked = shown[at];
    if (event.key === "ArrowDown") handled(() => go(verticalNeighbor(options(), at, true)));
    else if (event.key === "ArrowUp") handled(() => go(verticalNeighbor(options(), at, false)));
    else if (event.key === "ArrowRight" && across) handled(() => go(at + 1));
    else if (event.key === "ArrowLeft" && across) handled(() => go(at - 1));
    else if (event.key === "Home" && across) handled(() => go(0));
    else if (event.key === "End" && across) handled(() => go(shown.length - 1));
    else if (event.key === "Enter" && picked !== undefined)
      handled(() => void sceneTemplates.pick(picked));
  };

  /** Escape closes from anywhere here, and Tab stays in the panel. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      sceneTemplates.close();
    } else if (event.key === "Tab") {
      const stops = [
        ...(panel.current?.querySelectorAll<HTMLElement>("input, button:not([tabindex='-1'])") ??
          []),
      ];
      const index = stops.indexOf(document.activeElement as HTMLElement);
      const next = stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length];
      event.preventDefault();
      next?.focus();
    }
  };

  const startDrag = (template: string, event: DragEvent<HTMLElement>) => {
    const { name = blank ?? "", duration = 5 } = templateOf(template) ?? {};
    startTemplateDrag(event.dataTransfer, {
      kind: "template",
      id: template,
      makes: { name, duration },
    });
    // Once the browser has its picture of what is dragged: hiding that right away ends the drag.
    setTimeout(() => sceneTemplates.dragStarted());
  };

  const optionId = (index: number) => `${id}-${index}`;
  const title = t(restyles === undefined ? "scenePicker.title" : "scenePicker.restyle");
  return (
    <div
      className={styles.overlay}
      data-hidden={hidden || undefined}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) sceneTemplates.close();
      }}
    >
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- keys of all in it */}
      <div
        ref={panel}
        className={styles.panel}
        role="dialog"
        aria-label={title}
        onKeyDown={onKeyDown}
      >
        <div className={styles.head}>
          <label className={styles.search}>
            <Search size={16} aria-hidden />
            <input
              ref={input}
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-grid`}
              aria-activedescendant={shown.length > 0 ? optionId(at) : undefined}
              aria-label={t("scenePicker.search")}
              placeholder={t("scenePicker.search")}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => {
                inGrid.current = false;
                setQuery(event.target.value);
                setActive(undefined);
                setGroup(ALL);
              }}
              onKeyDown={onSearchKeyDown}
            />
          </label>
          {/* After a click the keyboard is with the search and the pictures again. */}
          <div className={styles.groups} onClick={() => input.current?.focus()}>
            <Segmented
              label={t("scenePicker.groups")}
              value={group}
              options={[
                { id: ALL, label: t("scenePicker.all") },
                ...GROUPS.map((one) => ({ id: one, label: groupName(t, one) })),
              ]}
              onChange={(next) => {
                setGroup(next);
                setQuery("");
                setActive(undefined);
              }}
            />
          </div>
        </div>
        <div
          id={`${id}-grid`}
          className={styles.grid}
          role="listbox"
          aria-label={title}
          data-tall={tall || undefined}
        >
          {shown.length === 0 && <p className={styles.none}>{t("scenePicker.none")}</p>}
          {shown.map((one, index) => {
            const name = templateOf(one)?.name ?? blank;
            return (
              <div
                key={one}
                id={optionId(index)}
                className={styles.option}
                role="option"
                aria-selected={index === at}
                aria-label={name}
                {...(one === now && { "aria-current": true })}
                draggable={restyles === undefined}
                onMouseMove={() => setActive(one)}
                onClick={() => void sceneTemplates.pick(one)}
                onDragStart={(event) => startDrag(one, event)}
                onDragEnd={(event) => {
                  timeline.showDrop(undefined);
                  // It may end before it got as far as hiding the panel.
                  const dropped = event.dataTransfer.dropEffect !== "none";
                  setTimeout(() => sceneTemplates.dragEnded(dropped));
                }}
              >
                <div className={styles.picture}>
                  {one === BLANK ? (
                    <span className={styles.blank} aria-hidden>
                      {t("scene.blank.title")}
                    </span>
                  ) : (
                    <TemplatePicture id={one} tall={tall} playing={index === at && !hidden} />
                  )}
                </div>
                <span className={styles.name}>
                  {name}
                  {one === now && <Check size={14} aria-hidden />}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
