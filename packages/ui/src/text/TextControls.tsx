import { inherited, isCaption, mergeText, textContentOf, type ClipState } from "@animaquill/core";
import {
  BUILT_IN_PROPERTIES,
  TEXT_VISUAL,
  type PropertySpec,
  type Transition,
} from "@animaquill/schema";
import { Highlighter, Languages } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { copyText } from "../app/copy-text.ts";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { trackClipId, trackOfClip } from "../mixer/track-clip.ts";
import { Button, IconButton } from "../parts/Button.tsx";
import { Segmented } from "../parts/Segmented.tsx";
import { Switch } from "../parts/Switch.tsx";
import { LineRow } from "../properties/LineRow.tsx";
import { linesOf, type LinePart } from "../properties/lines.ts";
import type { PropertyRows } from "../properties/rows.ts";
import { Section } from "../properties/Section.tsx";
import { SectionHeading, useFolded } from "../properties/SectionHeading.tsx";
import { holds } from "../workbench/hands.ts";
import { hasOwnLook, styleOf, textTarget, type TextTarget } from "./actions.ts";
import { MotionGrid, type MotionEdge } from "./MotionGrid.tsx";
import { StyleGrid } from "./StyleGrid.tsx";
import { STYLE_GROUPS } from "./style-grid.ts";
import styles from "./TextControls.module.css";

/** The groups of a text, by which they fold up. */
export const TEXT_SECTIONS = [
  "text:words",
  "text:styles",
  "text:font",
  "text:effects",
  "text:emphasis",
  "text:second",
  "text:spoken",
  "text:motion",
  "text:place",
  "transform",
  "opacity",
] as const;

const FONT_PATHS = [
  "text.font",
  "text.size",
  "text.weight",
  "text.italic",
  "text.color",
  "text.align",
  "text.lineHeight",
  "text.spacing",
];

/** What is there once it has a color, and what it gets when people switch it on. */
const SWITCHED = [
  { id: "stroke", color: "#000000", rest: ["width"] },
  { id: "shadow", color: "#000000b3", rest: ["x", "y", "blur"] },
  { id: "background", color: "#000000b3", rest: ["shape", "padding", "radius"] },
] as const;
type Switched = (typeof SWITCHED)[number];

const NO_COLOR = "#00000000";
const isSeen = (color: unknown) =>
  typeof color === "string" && !(color.length === 9 && color.endsWith("00"));

/** What a property of all captions of a track is: the same without keys, which a track has none of. */
const stills = new Map<string, PropertySpec>();
function specOf(path: string, still: boolean): PropertySpec {
  const spec = (TEXT_VISUAL.properties.find((one) => one.path === path) ??
    BUILT_IN_PROPERTIES[path]) as PropertySpec;
  if (!still) return spec;
  const known = stills.get(path) ?? { ...spec, animatable: false };
  stills.set(path, known);
  return known;
}

const pathsIn = (start: string) =>
  TEXT_VISUAL.properties.flatMap(({ path }) => (path.startsWith(start) ? [path] : []));

interface TextPropertiesProps {
  readonly rows: PropertyRows;
  /** The texts selected. */
  readonly clips: readonly string[];
  /** The track of captions selected instead. */
  readonly track?: string;
  readonly readOnly: boolean;
}

/**
 * What texts have, in the order people go through it: what it says, the font, what goes around it,
 * how it comes and goes, and where it is. Captions change together, as their track, unless people
 * say that it is about the selected ones only.
 */
export function TextProperties({ rows, clips, track, readOnly }: TextPropertiesProps) {
  const { timeline, text } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const { model, captionScope } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const captions =
    clips.length > 0 &&
    clips.every((id) => {
      const clip = model?.state.clips[id];
      return model !== undefined && clip !== undefined && isCaption(model.state, clip);
    });
  const target = useMemo(
    () => textTarget(model, clips, track, captionScope),
    [model, clips, track, captionScope],
  );
  // Of a locked track there is no target, and what it has still shows.
  const about = useMemo(() => {
    const ids = [...target.clips, ...target.tracks.map(trackClipId)];
    if (ids.length > 0) return ids;
    return track === undefined ? clips : [trackClipId(track)];
  }, [target, clips, track]);
  const key = about.join(" ");
  const still = about.some((id) => trackOfClip(id) !== undefined);
  const parts = useMemo(() => {
    const all = key.split(" ");
    const of = (paths: readonly string[]): readonly LinePart[] =>
      paths.map((path) => {
        const spec = specOf(path, still);
        const cells = all.map((clip) => ({ clip, spec }));
        return { spec, cells: cells as [(typeof cells)[number], ...typeof cells] };
      });
    return {
      font: of(FONT_PATHS),
      switched: SWITCHED.map(({ id, rest }) =>
        of([`text.${id}.color`, ...rest.map((name) => `text.${id}.${name}`)]),
      ),
      emphasis: of(["text.emphasis.color", "text.emphasis.scale"]),
      second: of(["text.second.font", "text.second.size", "text.second.color", "text.second.gap"]),
      spoken: of(["text.spoken.color"]),
      place: of(["text.place"]),
      transform: of(pathsIn("transform.")),
      opacity: of([...pathsIn("opacity"), ...pathsIn("blend")]),
    };
  }, [key, still]);
  const [only] = clips.length === 1 ? clips : [];
  const shownClips = useMemo(() => {
    if (!model) return [];
    const ofTracks = model.rows.filter(({ id }) => target.tracks.includes(id));
    return [
      ...target.clips.flatMap((id) => model.boxes.get(id)?.clip ?? []),
      ...ofTracks.flatMap((row) => row.clips.map(({ clip }) => clip)),
    ];
  }, [model, target]);
  const has = useMemo(() => {
    const contents = state ? shownClips.map((clip) => textContentOf(state, clip)) : [];
    return {
      emphasis: contents.some(({ emphasis = [] }) => emphasis.length > 0),
      second: contents.some(({ second = "" }) => second !== ""),
      spoken: contents.some(({ words }) => words !== undefined),
    };
  }, [state, shownClips]);
  const current = useMemo(
    () => (state && model ? styleOf(state, model.id, target) : undefined),
    [state, model, target],
  );
  const marks = captions && captionScope === "item";
  const section = (id: string, title: string, of: readonly LinePart[], eager = true) => (
    <Section
      key={`${key} ${id}`}
      rows={rows}
      parts={of}
      name={title}
      fold={id}
      eager={eager}
      ownMarks={marks}
    />
  );
  return (
    <>
      {only !== undefined && <WordsGroup key={only} clip={only} readOnly={readOnly} />}
      {captions && <ScopeRow clips={clips} count={clips.length} readOnly={readOnly} />}
      {only === undefined && (
        <Group id="text:styles" title={t("text.look")}>
          <StyleGrid
            label={t("text.look")}
            items={ALL_STYLES}
            small
            current={current}
            disabled={readOnly}
            onChoose={(style) => void text.restyle(style, target)}
          />
        </Group>
      )}
      {section("text:font", t("property.name.text.font"), parts.font)}
      {SWITCHED.map((one, index) => (
        <SwitchedGroup
          key={`${key} ${one.id}`}
          rows={rows}
          what={one}
          parts={parts.switched[index] as readonly LinePart[]}
          readOnly={readOnly}
          ownMarks={marks}
        />
      ))}
      {has.emphasis && section("text:emphasis", t("property.group.emphasis"), parts.emphasis)}
      {has.second && section("text:second", t("property.group.second"), parts.second)}
      {has.spoken && section("text:spoken", t("property.group.spoken"), parts.spoken)}
      <Motions target={target} clips={shownClips} readOnly={readOnly} />
      {section("text:place", t("property.name.text.place"), parts.place)}
      {section("transform", t("property.section.transform"), parts.transform, false)}
      {section("opacity", t("property.section.opacity"), parts.opacity, false)}
    </>
  );
}

const ALL_STYLES = STYLE_GROUPS.flatMap(({ styles: all }) => all);

/** A group of the tab with something else in it than rows. */
function Group({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  const folded = useFolded(id);
  const body = useId();
  return (
    <section className={styles.group} aria-label={title} data-folded={folded || undefined}>
      <SectionHeading id={id} title={title} folded={folded} controls={body} />
      <div id={body} className={styles.body} hidden={folded}>
        {!folded && children}
      </div>
    </section>
  );
}

/** Whether changes are about all captions of the track or only the selected ones. */
function ScopeRow({
  clips,
  count,
  readOnly,
}: {
  readonly clips: readonly string[];
  readonly count: number;
  readonly readOnly: boolean;
}) {
  const { timeline, text } = useWorkbench();
  const { t } = useTranslation();
  const { model, captionScope } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const own = clips.filter((id) => {
    const clip = model?.state.clips[id];
    return clip !== undefined && hasOwnLook(clip);
  });
  return (
    <div className={styles.scope}>
      <Segmented
        label={t("text.scope.title")}
        value={captionScope}
        options={[
          { id: "track", label: t("text.scope.track") },
          { id: "item", label: t(count > 1 ? "text.scope.items" : "text.scope.item") },
        ]}
        onChange={(scope) => timeline.setCaptionScope(scope)}
        className={styles.scopeChoice}
      />
      {own.length > 0 && (
        <Button
          kind="bare"
          size="small"
          disabled={readOnly}
          onClick={() => void text.clearOwnLook(own)}
        >
          {t("text.scope.follow")}
        </Button>
      )}
    </div>
  );
}

/** Strokes, shadows and grounds: one line with a switch, and what they have once it is on. */
function SwitchedGroup({
  rows,
  what,
  parts,
  readOnly,
  ownMarks,
}: {
  readonly rows: PropertyRows;
  readonly what: Switched;
  readonly parts: readonly LinePart[];
  readonly readOnly: boolean;
  readonly ownMarks: boolean;
}) {
  const { properties } = useWorkbench();
  const { t } = useTranslation();
  const path = `text.${what.id}.color`;
  const cells = (parts[0] as LinePart).cells;
  const shown = () => cells.map(({ clip, spec }) => rows.inspect(clip, spec)?.row);
  const on = useSyncExternalStore(rows.subscribeFor(cells.length), () =>
    shown().some((row) => row?.animated === true || isSeen(row?.value)),
  );
  // What it was before people switched it off, for when they switch it on again.
  const before = useRef<string>(undefined);
  const title = t(`property.group.${what.id}`);
  const lines = useMemo(
    () => linesOf(parts).map((line) => ({ ...line, startsGroup: undefined })),
    [parts],
  );
  const toggle = () => {
    const [color] = shown().flatMap((row) => (isSeen(row?.value) ? [String(row?.value)] : []));
    if (on) before.current = color;
    const value = on ? NO_COLOR : (before.current ?? what.color);
    properties.commit(cells.map(({ clip }) => ({ owner: { clip }, path, op: "set", value })));
  };
  return (
    <section className={styles.group} aria-label={title}>
      <div className={styles.switched}>
        <span className={styles.switchedName} aria-hidden>
          {title}
        </span>
        <Switch label={title} checked={on} disabled={readOnly} onChange={toggle} />
      </div>
      {on && (
        <div>
          {lines.map((line) => (
            <LineRow key={line.parts[0].spec.path} rows={rows} line={line} ownMarks={ownMarks} />
          ))}
        </div>
      )}
    </section>
  );
}

function Motions({
  target,
  clips,
  readOnly,
}: {
  readonly target: TextTarget;
  readonly clips: readonly ClipState[];
  readonly readOnly: boolean;
}) {
  const { timeline, text } = useWorkbench();
  const { t } = useTranslation();
  const { model } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const motions = useMemo(() => {
    const of = (edge: MotionEdge): Transition | "mixed" | undefined => {
      const all = [
        ...target.tracks.map((id) => {
          const track = model?.state.tracks[id];
          return track?.kind === "caption" ? track[edge] : undefined;
        }),
        ...target.clips.map((id) => {
          const clip = clips.find((one) => one.id === id);
          return clip && inherited(clip, model?.state.tracks[clip.track])[edge];
        }),
      ];
      const [first, ...others] = all;
      return others.every((one) => one?.type === first?.type) ? first : "mixed";
    };
    return { enter: of("enter"), exit: of("exit") };
  }, [model, target, clips]);
  return (
    <Group id="text:motion" title={t("text.motion.title")}>
      <MotionGrid
        motions={motions}
        disabled={readOnly}
        onChoose={(edge, type) => void text.setMotion(target, edge, type)}
        onLast={(edge, duration) => void text.setMotionLength(target, edge, duration)}
      />
    </Group>
  );
}

/* What a text says. */

interface Words {
  readonly text: string;
  readonly second: string;
  readonly emphasis: readonly string[];
}

/**
 * What a text says, to type here as well as on the picture. It is one step once people leave the
 * field. Where somebody else changed the same words meanwhile, both changes stay, or people choose.
 */
function WordsGroup({ clip: id, readOnly }: { readonly clip: string; readonly readOnly: boolean }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const { model } = useSyncExternalStore(
    workbench.timeline.subscribe,
    workbench.timeline.getSnapshot,
  );
  const clip = model?.state.clips[id];
  const words = useMemo((): Words => {
    const {
      text = "",
      second = "",
      emphasis = [],
    } = state && clip ? textContentOf(state, clip) : {};
    return { text, second, emphasis };
  }, [state, clip]);
  const [adding, setAdding] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const [chosen, setChosen] = useState("");

  useEffect(() => {
    const take = () => {
      const element = field.current;
      if (!element || !workbench.takeTyping(id)) return;
      element.focus({ preventScroll: true });
      element.select();
    };
    take();
    return workbench.subscribeTyping(take);
  }, [workbench, id]);

  const write = (changes: Partial<Words>) => {
    const now = workbench.timeline.model?.state.clips[id];
    if (!now || !workbench.timeline.model) return Promise.resolve(false);
    if (now.source.kind !== "text" && now.source.kind !== "caption") return Promise.resolve(false);
    const { second = words.second, emphasis = words.emphasis, text = words.text } = changes;
    const { second: _second, emphasis: _emphasis, ...source } = now.source;
    const kept = emphasis.filter((one) => text.includes(one) || second.includes(one));
    const next = {
      ...source,
      // A string of the string tables stays one until people write something else.
      ...(changes.text !== undefined && { text }),
      ...(second !== "" && { second: changes.second === undefined ? _second : second }),
      ...(kept.length > 0 && { emphasis: kept }),
    };
    return workbench.text.run([
      {
        type: "clip.update",
        params: { timeline: workbench.timeline.model.id, clip: id, changes: { source: next } },
      },
    ]);
  };
  const stands = chosen !== "" && words.emphasis.includes(chosen);

  return (
    <Group id="text:words" title={t("text.says")}>
      <div {...holds("clip", id)}>
        <WordsField
          ref={field}
          label={t("text.says")}
          value={words.text}
          readOnly={readOnly}
          onWrite={(text) => write({ text })}
          onChoose={setChosen}
        />
        {(words.second !== "" || adding) && (
          <WordsField
            label={t("property.group.second")}
            value={words.second}
            readOnly={readOnly}
            autoFocus={adding}
            onWrite={(second) => write({ second })}
            onLeave={() => setAdding(false)}
          />
        )}
        <div className={styles.wordsTools}>
          {words.emphasis.map((word) => (
            <Button
              key={word}
              kind="bare"
              size="small"
              disabled={readOnly}
              className={styles.stands}
              aria-label={t("text.plainAgain", { word, interpolation: { escapeValue: false } })}
              title={t("text.plainAgain", { word, interpolation: { escapeValue: false } })}
              onClick={() => void write({ emphasis: words.emphasis.filter((one) => one !== word) })}
            >
              {word}
            </Button>
          ))}
          <span className={styles.wordsEnd}>
            <IconButton
              label={t("text.emphasize")}
              usage={t("text.emphasizeHelp")}
              size="small"
              pressed={stands}
              disabled={readOnly || chosen === ""}
              // What is chosen in the field stays chosen.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() =>
                void write({
                  text: field.current?.value ?? words.text,
                  emphasis: stands
                    ? words.emphasis.filter((one) => one !== chosen)
                    : [...words.emphasis, chosen],
                })
              }
            >
              <Highlighter size={13} />
            </IconButton>
            <IconButton
              label={t("property.group.second")}
              usage={t("text.secondHelp")}
              size="small"
              pressed={words.second !== "" || adding}
              disabled={readOnly}
              onClick={() => {
                if (words.second === "") setAdding(!adding);
                else void write({ second: "" });
              }}
            >
              <Languages size={13} />
            </IconButton>
          </span>
        </div>
      </div>
    </Group>
  );
}

interface WordsFieldProps {
  readonly ref?: Ref<HTMLTextAreaElement>;
  readonly label: string;
  readonly value: string;
  readonly readOnly: boolean;
  readonly autoFocus?: boolean;
  readonly onWrite: (text: string) => Promise<boolean>;
  /** What is chosen in it, on one line. */
  readonly onChoose?: (words: string) => void;
  readonly onLeave?: () => void;
}

function WordsField(props: WordsFieldProps) {
  const { ref, label, value, readOnly, autoFocus = false, onWrite, onChoose, onLeave } = props;
  const { notifications } = useWorkbench();
  const { t } = useTranslation();
  /** What people typed and what they started from, while it is not written yet. */
  const [typed, setTyped] = useState<{ readonly text: string; readonly from: string }>();
  const [clash, setClash] = useState<string>();
  const typing = useRef(typed);
  const latest = useRef({ value, onWrite });
  useLayoutEffect(() => {
    latest.current = { value, onWrite };
  });
  const type = (next: typeof typed) => {
    typing.current = next;
    setTyped(next);
    setClash(undefined);
  };
  const finish = (keep?: "mine" | "theirs") => {
    const now = typing.current;
    if (!now) return;
    const { value: theirs, onWrite: put } = latest.current;
    let { text } = now;
    if (keep !== "mine" && theirs !== now.from && theirs !== text) {
      const merged = mergeText(now.from, text, theirs);
      if (keep === undefined && merged.conflicts.length > 0) {
        setClash(theirs);
        return;
      }
      text = keep === "theirs" ? theirs : merged.text;
    }
    type(undefined);
    if (text !== theirs) void put(text);
  };
  // Another text gets selected while people type here: what they typed is kept.
  useEffect(
    () => () => {
      const now = typing.current;
      if (!now) return;
      typing.current = undefined;
      const { value: theirs, onWrite: put } = latest.current;
      const merged = mergeText(now.from, now.text, theirs);
      if (merged.text === theirs) return;
      void put(merged.text).then((done) => {
        if (done) return;
        const copy = { label: t("text.copyTyped"), run: () => void copyText(now.text) };
        notifications.push(t("text.gone"), { actions: [copy] });
      });
    },
    [notifications, t],
  );
  const shown = typed?.text ?? value;
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const done =
      event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey));
    if (!done) return;
    event.preventDefault();
    event.stopPropagation();
    const around = event.currentTarget.closest<HTMLElement>("[tabindex]");
    if (around) around.focus({ preventScroll: true });
    else event.currentTarget.blur();
  };
  return (
    <>
      <textarea
        ref={ref}
        className={styles.words}
        aria-label={label}
        value={shown}
        readOnly={readOnly}
        rows={Math.min(Math.max(shown.split("\n").length, 2), 6)}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- people just asked for this field
        autoFocus={autoFocus}
        spellCheck={false}
        onChange={({ target }) => type({ text: target.value, from: typing.current?.from ?? value })}
        onSelect={({ currentTarget: { value: all, selectionStart, selectionEnd } }) => {
          const words = all.slice(selectionStart, selectionEnd).trim();
          onChoose?.(words.includes("\n") ? "" : words);
        }}
        onBlur={() => {
          finish();
          onLeave?.();
        }}
        onKeyDown={onKeyDown}
      />
      {clash !== undefined && (
        <div className={styles.clash} role="alert">
          <span>{t("text.clash", { text: clash, interpolation: { escapeValue: false } })}</span>
          <Button size="small" onClick={() => finish("mine")}>
            {t("text.useMine")}
          </Button>
          <Button size="small" onClick={() => finish("theirs")}>
            {t("text.useTheirs")}
          </Button>
        </div>
      )}
    </>
  );
}
