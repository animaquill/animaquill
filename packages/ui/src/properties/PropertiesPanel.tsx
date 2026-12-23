import {
  SCENE_OBJECT_TYPES,
  effectsOf,
  objectsOf,
  EFFECT_OBJECT_TYPES,
  type ClipState,
} from "@animaquill/core";
import {
  CLIP_SOUND,
  MASTER_SOUND,
  type ObjectDescriptor,
  type PropertySpec,
} from "@animaquill/schema";
import type { TFunction } from "i18next";
import { SlidersHorizontal } from "lucide-react";
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import type { ClipBox } from "../timeline/model.ts";
import { RecordButton } from "../keyframes/RecordButton.tsx";
import {
  inspectSelection,
  type Blocked,
  type Selected,
  inspectSeveral,
  type Several,
} from "./inspect.ts";
import { clipName, kindNameOf } from "./names.ts";
import styles from "./PropertiesPanel.module.css";
import { PropertyRows } from "./rows.ts";
import { LoopRow } from "./LoopRow.tsx";
import { SPEED_SECTION, SpeedControls } from "./SpeedControls.tsx";
import { EffectsSection } from "./EffectsSection.tsx";
import { SectionHeading, SectionsScope, useFolded } from "./SectionHeading.tsx";
import { effectSectionId, isEffectObject, sectionsOf, type PropertySection } from "./sections.ts";
import { TransitionProperties } from "./TransitionProperties.tsx";
import { ResourceInspector } from "../resources/ResourceInspector.tsx";
import { MASTER_CLIP, trackClipId, withTrackClip } from "../mixer/track-clip.ts";
import { useTrackName } from "../mixer/names.ts";
import { holdsProperties } from "../workbench/hands.ts";
import { AiGroupDot } from "../app/AiDot.tsx";
import { ClipColorField } from "../color/ClipColor.tsx";
import { effectName } from "../resources/effects.ts";
import { ClipNameField } from "../timeline/ClipNameField.tsx";
import { TemplateRow } from "../templates/TemplateRow.tsx";
import { templateOfClip } from "../templates/templates.ts";
import { LineRow } from "./LineRow.tsx";
import { commonSections, linesOf, partsOf, type CommonSection, type LinePart } from "./lines.ts";

type ClipSelected = Extract<Selected, { kind: "clip" }>;

/** How tall a row is, for what is not on screen yet. A row that says more is taller. */
const ROW_HEIGHT = 25;
const HEADING_HEIGHT = 28;
/** How far from the screen a section starts to show what it has, so that scrolling finds it there. */
const NEAR_SCREEN = "600px 0px";
/** The first sections show right away: most clips have no more, and the rest is below them. */
const EAGER_SECTIONS = 4;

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
      ([entry]) => setNear(entry?.isIntersecting === true),
      { root, rootMargin: NEAR_SCREEN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

interface SectionProps {
  readonly rows: PropertyRows;
  /** What it shows, the same list for as long as nothing in it changed. */
  readonly parts: readonly LinePart[];
  readonly name: string | undefined;
  readonly eager: boolean;
  /** A group that folds up, by its id, see sections.ts. Without one it always shows. */
  readonly fold?: string | undefined;
}

/**
 * The properties of one object, or of one group of them. Only what is near the screen has rows: a
 * skeleton has hundreds of bones, and each row follows the playhead. A group that is folded up has
 * only its title, which says whether there are keys in it.
 */
const Section = memo(function Section({ rows, parts, name, eager, fold }: SectionProps) {
  const element = useRef<HTMLElement>(null);
  const heading = useRef<HTMLButtonElement>(null);
  const contentId = useId();
  // A field that somebody is in stays, also when they scroll away from it.
  const [focused, setFocused] = useState(false);
  const folded = useFolded(fold);
  const near = (useNearScreen(element, eager) || focused) && !folded;
  const lines = useMemo(() => linesOf(parts), [parts]);
  const cells = useMemo(() => parts.flatMap((part) => part.cells), [parts]);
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
          lines.map((line) => <LineRow key={line.parts[0].spec.path} rows={rows} line={line} />)}
      </div>
    </section>
  );
});

/** Why none of these clips can change now, if they cannot. */
function useBlocked(rows: PropertyRows, clips: readonly string[]): Blocked | undefined {
  return useSyncExternalStore(rows.subscribe, () => {
    // One that can is enough, and it is mostly the first: this runs in every frame.
    if (clips.some((clip) => rows.blockedOf(clip) === undefined)) return undefined;
    const [first] = clips;
    return first === undefined ? undefined : rows.blockedOf(first);
  });
}

/** Says why the controls do not react, and how to change that when something can be done. */
function BlockedHint({ blocked }: { blocked: Blocked }) {
  const { trials } = useWorkbench();
  const { t } = useTranslation();
  return (
    <div className={styles.hint} role="status">
      <span>{t(`property.blocked.${blocked}`)}</span>
      {blocked === "comparing" && (
        <button type="button" className={styles.hintButton} onClick={() => trials.toggleCompare()}>
          {t("trial.backToTrial")}
        </button>
      )}
    </div>
  );
}

function PanelHeader({ title, kind }: { title: ReactNode; kind?: string | undefined }) {
  return (
    <header className={styles.header}>
      {title}
      {kind !== undefined && <span className={styles.kind}>{kind}</span>}
      <span className={styles.headerEnd}>
        <RecordButton />
      </span>
    </header>
  );
}

/** What a clip is called, which a click opens to change. */
function ClipTitle({ clip, locked }: { clip: ClipState; locked: boolean }) {
  const { store } = useSession();
  const { t } = useTranslation();
  const [typing, setTyping] = useState(false);
  const name = clipName(t, store?.getState(), clip);
  if (!typing || locked) {
    return (
      <button
        type="button"
        className={styles.titleButton}
        aria-label={t("property.rename", { name })}
        title={name}
        disabled={locked}
        onClick={() => setTyping(true)}
      >
        {name}
      </button>
    );
  }
  return (
    <ClipNameField
      clip={clip}
      className={styles.titleField}
      onDone={(field, byKey) => {
        // Undo means the project again.
        if (byKey) field.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
        setTyping(false);
      }}
    />
  );
}

/** The color of clips that are only a color, as the first of their rows. */
function ColorRow({ clips, readOnly }: { clips: readonly string[]; readOnly: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={styles.row} role="group" aria-label={t("color.name")}>
      <span className={styles.name}>{t("color.name")}</span>
      <div className={styles.cell}>
        <ClipColorField clips={clips} readOnly={readOnly} />
      </div>
    </div>
  );
}

/** A sound that code makes says how that is going, and one that failed can try again. */
function SoundStatus({ clip }: { clip: ClipBox["clip"] }) {
  const { sounds } = useWorkbench();
  const { t } = useTranslation();
  useSyncExternalStore(sounds.subscribe, sounds.getVersion);
  const sound = sounds.stateOf(clip);
  if (!sound || sound.state === "ready") return null;
  return (
    <div className={styles.hint} role="status">
      <span>{t(`sound.state.${sound.state}`)}</span>
      {sound.state === "failed" && (
        <button type="button" className={styles.hintButton} onClick={() => sounds.retry(clip)}>
          {t("sound.retry")}
        </button>
      )}
    </div>
  );
}

/** What an object of a clip is called by itself, unless it is the clip itself. */
function ownName(t: TFunction, { type, name, id }: ObjectDescriptor): string | undefined {
  if (type === "clip.visual") return undefined;
  if (type === "clip.sound") return t("keyframes.objects.sound");
  if (type === "clip.text") return t("keyframes.objects.text");
  if (type === SCENE_OBJECT_TYPES.params) return t("keyframes.objects.params");
  if (type === SCENE_OBJECT_TYPES.elements) return t("keyframes.objects.elements");
  if (type === SCENE_OBJECT_TYPES.element)
    return t("property.section.element", { name: name ?? id });
  return name ?? id;
}

/** What a group of the properties tab is called, see sections.ts. */
function sectionName(
  t: TFunction,
  section: PropertySection,
  byId: ReadonlyMap<string, ObjectDescriptor>,
): string {
  if (section.kind !== "object") return t(`property.section.${section.kind}`);
  return objectName(t, section.object, byId) ?? t("property.section.other");
}

/** Objects can be inside each other, which a flat list says with the names of what they are in. */
const MAX_NAMED_PARENTS = 4;

function objectName(
  t: TFunction,
  object: ObjectDescriptor,
  byId: ReadonlyMap<string, ObjectDescriptor>,
): string | undefined {
  const own = ownName(t, object);
  if (own === undefined) return undefined;
  const names = [own];
  const seen = new Set([object.id]);
  let parent = object.parent === undefined ? undefined : byId.get(object.parent);
  // An element says that it is one by itself.
  while (
    parent &&
    parent.type !== SCENE_OBJECT_TYPES.elements &&
    !seen.has(parent.id) &&
    names.length <= MAX_NAMED_PARENTS
  ) {
    seen.add(parent.id);
    names.unshift(ownName(t, parent) ?? parent.id);
    parent = parent.parent === undefined ? undefined : byId.get(parent.parent);
  }
  return names.join(" › ");
}

function ClipProperties({ selected, rows }: { selected: ClipSelected; rows: PropertyRows }) {
  const { t } = useTranslation();
  const { store } = useSession();
  const { box, objects } = selected;
  const blocked = useBlocked(rows, [box.id]);
  const state = useProject(store);
  const byId = new Map(objects.map((object) => [object.id, object]));
  const { kind } = box.clip.source;
  const kindName = kindNameOf(t, box.clip);
  const template = templateOfClip(state, box.clip.source);
  // What a scene says and how it looks comes before where it is and how fast it plays.
  const [params, sections] = useMemo(() => {
    const all = sectionsOf(objects);
    const isParams = ({ object }: PropertySection) => object.type === SCENE_OBJECT_TYPES.params;
    return [all.filter(isParams), all.filter((one) => !isParams(one))];
  }, [objects]);
  const sound = selected.sound;
  const soundSections = useMemo(
    () => sectionsOf(sound?.objects.filter((object) => object.type === "clip.sound") ?? []),
    [sound],
  );
  const effectRows = effectRowsOf(rows, box.id, objects);
  const ids = useMemo(
    () => [
      ...params.map(({ id }) => id),
      SPEED_SECTION,
      ...sections.map(({ id }) => id),
      ...effectsOf(box.clip).map(({ type }) => effectSectionId(type)),
      ...soundSections.map(({ id }) => id),
    ],
    [params, sections, soundSections, box.clip],
  );
  const show = (section: PropertySection, eager: boolean) => (
    // Another clip gets fields of its own, so nothing typed can end up on the wrong one.
    <Section
      key={`${box.id} ${section.id}`}
      rows={rows}
      parts={partsOf(box.id, section.object)}
      name={sectionName(t, section, byId)}
      fold={section.id}
      eager={eager}
    />
  );
  return (
    <SectionsScope kind={kind} ids={ids}>
      <PanelHeader
        title={<ClipTitle key={box.id} clip={box.clip} locked={blocked === "locked"} />}
        kind={clipName(t, store?.getState(), box.clip) === kindName ? undefined : kindName}
      />
      {template && (
        <TemplateRow clip={box.id} template={template} readOnly={blocked !== undefined} />
      )}
      {kind === "sound" && <SoundStatus clip={box.clip} />}
      {blocked && <BlockedHint blocked={blocked} />}
      <div
        className={styles.rows}
        data-readonly={blocked !== undefined || undefined}
        {...holdsProperties(box.id)}
      >
        {params.map((section) => show(section, true))}
        {kind === "color" && <ColorRow clips={[box.id]} readOnly={blocked !== undefined} />}
        <LoopRow clip={box.clip} sound={sound?.box.clip} readOnly={blocked !== undefined} />
        <SpeedControls
          key={box.id}
          clips={sound ? [box.id, sound.box.id] : [box.id]}
          readOnly={blocked !== undefined}
        />
        {sections.map((section, index) => show(section, params.length + index < EAGER_SECTIONS))}
        <EffectsSection
          clip={box.clip}
          objects={objects}
          readOnly={blocked !== undefined}
          rows={effectRows}
          propertyRows={rows}
        />
        {sound &&
          soundSections.map((section) => (
            // The sound linked to the picture: its own clip, with its own playhead and keys.
            <Section
              key={`${sound.box.id} ${section.id}`}
              rows={rows}
              parts={partsOf(sound.box.id, section.object)}
              name={t("keyframes.objects.sound")}
              fold={section.id}
              eager
            />
          ))}
      </div>
    </SectionsScope>
  );
}

/** The rows of what each effect of a clip takes, by its object, for the list of its effects. */
function effectRowsOf(rows: PropertyRows, clip: string, objects: readonly ObjectDescriptor[]) {
  return new Map(
    objects
      .filter((object) => isEffectObject(object) && object.properties.length > 0)
      .map((object) => [
        object.id,
        <Section
          key={`${clip} ${object.id}`}
          rows={rows}
          parts={partsOf(clip, object)}
          name={undefined}
          eager
        />,
      ]),
  );
}

/** What a group that several clips have in common is called. */
function commonName(
  t: TFunction,
  { section }: CommonSection,
  objects: readonly ObjectDescriptor[],
) {
  const { object } = section;
  if (isEffectObject(object)) {
    return effectName(t, object.type?.slice(EFFECT_OBJECT_TYPES.prefix.length) ?? "");
  }
  return sectionName(t, section, new Map(objects.map((one) => [one.id, one])));
}

/** Several clips: what they have in common, which changes on all of them at once. */
function SeveralProperties({ several, rows }: { several: Several; rows: PropertyRows }) {
  const { t } = useTranslation();
  const { clips, sounds, count } = several;
  const all = [...clips, ...sounds].map(({ clip }) => clip);
  const blocked = useBlocked(rows, all);
  const sections = useMemo(() => commonSections(clips), [clips]);
  const ofSound = useMemo(() => commonSections(sounds), [sounds]);
  const colored = clips.length > 0 && clips.every(({ kind }) => kind === "color");
  const ids = useMemo(
    () => [SPEED_SECTION, ...[...sections, ...ofSound].map(({ section }) => section.id)],
    [sections, ofSound],
  );
  const key = all.join(" ");
  const groups = [
    ...sections.map((one) => ({ one, objects: clips[0]?.objects ?? [] })),
    ...ofSound.map((one) => ({ one, objects: sounds[0]?.objects ?? [] })),
  ];
  return (
    <SectionsScope kind="several" ids={ids}>
      <PanelHeader
        title={<span className={styles.title}>{t("property.several", { count })}</span>}
      />
      {blocked && <BlockedHint blocked={blocked} />}
      {!colored && groups.length === 0 ? (
        <Message text={t("property.nothingShared")} />
      ) : (
        <div
          className={styles.rows}
          data-readonly={blocked !== undefined || undefined}
          {...holdsProperties(all)}
        >
          {colored && (
            <ColorRow clips={clips.map(({ clip }) => clip)} readOnly={blocked !== undefined} />
          )}
          <SpeedControls key={key} clips={all} readOnly={blocked !== undefined} />
          {groups.map(({ one, objects }, index) => (
            <Section
              key={`${key} ${one.section.id}`}
              rows={rows}
              parts={one.parts}
              name={commonName(t, one, objects)}
              fold={one.section.id}
              eager={index < EAGER_SECTIONS}
            />
          ))}
        </div>
      )}
    </SectionsScope>
  );
}

/**
 * A selected track of sound, or the master: its volume (and the pan of a track, the safe limiter of
 * the master), as the mixer has them, keyed on the timeline's time, and its effects. They write to
 * the track or the master, see `withTrackClip`.
 */
function StandInProperties({ track, rows }: { track: string; rows: PropertyRows }) {
  const { timeline } = useWorkbench();
  const { t } = useTranslation();
  const trackName = useTrackName();
  const { model } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const master = track === MASTER_CLIP;
  const clip = master ? MASTER_CLIP : trackClipId(track);
  const blocked = useBlocked(rows, [clip]);
  const shown = model && withTrackClip(model, track);
  const box = shown?.boxes.get(clip);
  const row = master ? undefined : model?.rows.find((one) => one.id === track);
  if (!box || (!master && !row)) return null;
  const objects = objectsOf(box.clip);
  const own = master ? MASTER_SOUND : CLIP_SOUND;
  const ids = [
    master ? "master" : "sound",
    ...effectsOf(box.clip).map(({ type }) => effectSectionId(type)),
  ];
  return (
    <SectionsScope kind={master ? "master" : "track"} ids={ids}>
      <PanelHeader
        title={<span className={styles.title}>{row ? trackName(row) : t("mixer.master")}</span>}
      />
      {blocked && <BlockedHint blocked={blocked} />}
      <div
        className={styles.rows}
        data-readonly={blocked !== undefined || undefined}
        {...holdsProperties(clip)}
      >
        <Section
          key={clip}
          rows={rows}
          parts={partsOf(clip, own)}
          name={t(master ? "property.section.master" : "property.section.sound")}
          fold={master ? "master" : "sound"}
          eager
        />
        <EffectsSection
          clip={box.clip}
          objects={objects}
          readOnly={blocked !== undefined}
          rows={effectRowsOf(rows, clip, objects)}
          propertyRows={rows}
        />
      </div>
    </SectionsScope>
  );
}

function Message({ text }: { text: string }) {
  return (
    <div className={styles.message}>
      <SlidersHorizontal size={32} />
      <p>{text}</p>
    </div>
  );
}

export function PropertiesPanel() {
  const { timeline, trials, keyframes, registrations, library, textBoxes } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const { inspected } = useSyncExternalStore(library.subscribe, library.getSnapshot);
  // What changes which properties there are. Where the playhead is, rows look at for themselves.
  const state = useProject(store);
  const { model, selection, transition, track } = useSyncExternalStore(
    timeline.subscribe,
    timeline.getSnapshot,
  );
  const trial = useSyncExternalStore(trials.subscribe, trials.getSnapshot);
  const { comparing } = trial;
  const registered = useSyncExternalStore(registrations.subscribe, registrations.getVersion);
  const rows = useMemo(() => {
    // With the clip of a selected track among the clips, see `withTrackClip`.
    const shown = {
      get model() {
        const { model: now, track: selected } = timeline.getSnapshot();
        return now && withTrackClip(now, selected);
      },
      get frame() {
        return timeline.shownFrame;
      },
      subscribe: timeline.subscribe,
      subscribeView: timeline.subscribeView,
    };
    return new PropertyRows({
      timeline: shown,
      trials,
      state: () => store?.getState(),
      textSizes: textBoxes,
    });
  }, [timeline, trials, store, textBoxes]);
  const { describe } = keyframes;
  const view = { look: trials.look, comparing, describe };
  const selected: Selected = model ? inspectSelection(model, selection, view) : { kind: "nothing" };
  const isSeveral = selected.kind === "several";
  const several = useMemo(
    () => (isSeveral && model ? inspectSeveral(model, selection, view) : undefined),
    // Thousands can be selected: only what changes what they have in common looks at them again.
    // `trial` changes with what is being tried, and `registered` with what scenes say they have.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [isSeveral, model, selection, state, trial, registered, trials.look, describe],
  );
  // What people chose last was something in the assets tab, to look at it.
  if (inspected !== undefined && store) {
    return (
      <div className={styles.panel} tabIndex={-1} data-scroll>
        <ResourceInspector key={inspected} id={inspected} />
      </div>
    );
  }
  // A transition is what people look at instead of clips, and has nothing of theirs.
  if (transition) {
    return (
      <div className={styles.panel} tabIndex={-1} data-scroll>
        <TransitionProperties choice={transition} />
      </div>
    );
  }

  return (
    // Focusable, so that the keyboard has somewhere to go after a field, without a frame around it.
    <div className={styles.panel} tabIndex={-1} data-scroll>
      {selected.kind === "nothing" && track !== undefined && (
        <StandInProperties track={track} rows={rows} />
      )}
      {selected.kind === "nothing" && track === undefined && (
        <Message text={t("property.nothing")} />
      )}
      {selected.kind === "no-properties" && <Message text={t("property.noProperties")} />}
      {several && <SeveralProperties several={several} rows={rows} />}
      {selected.kind === "clip" && <ClipProperties selected={selected} rows={rows} />}
    </div>
  );
}
