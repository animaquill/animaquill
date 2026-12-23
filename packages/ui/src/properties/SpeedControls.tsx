import { isTimed } from "@animaquill/core";
import {
  BUILT_IN_PROPERTIES,
  LEAST_SPEED,
  MOST_SPEED,
  formatTime,
  type PropertySpec,
} from "@animaquill/schema";
import { ArrowRightToLine, Music2, Rewind, type LucideIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "../app/Tip.tsx";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import {
  formatTimecode,
  frameAt,
  frameTime,
  parseTimecode,
  type FrameRate,
} from "../timeline/frames.ts";
import type { ClipBox } from "../timeline/model.ts";
import {
  formatSpeed,
  formatTimes,
  isFrozen,
  isReversed,
  speedOf,
  type SpeedChange,
} from "../timeline/speed.ts";
import { NumberField } from "./NumberField.tsx";
import styles from "./PropertiesPanel.module.css";
import { SectionHeading, useFolded, useUnfold } from "./SectionHeading.tsx";
import { SPEED_MARKS, speedShare, speedAtShare, timesBetween } from "./speed-scale.ts";
import { Slider } from "./Slider.tsx";

/** The group of the properties tab that this is, see sections.ts. */
export const SPEED_SECTION = "speed";

const SPEC: PropertySpec = {
  path: "time.speed",
  type: "number",
  unit: "speed",
  default: 1,
  min: LEAST_SPEED,
  max: MOST_SPEED,
};
const PITCH_PATH = "audio.preservePitch";
const SOUNDS = new Set(["audio", "sound"]);

/** What all of some values are, or undefined where they differ. */
const shared = <T,>(values: readonly T[]): T | undefined =>
  values.every((value) => value === values[0]) ? values[0] : undefined;

/**
 * How fast clips go: so many times their own speed, or how long they are then, each of which says
 * the other; which way; and whether what else is on the timeline goes along. It is no property and
 * has no keys. The timeline and the preview show a drag as it goes, see `SpeedEdits`. Nothing for
 * clips that have no speed, such as a caption, or that stand still.
 */
export function SpeedControls({
  clips,
  readOnly,
}: {
  /** The clips it is about, by id, with the sound linked to them. */
  clips: readonly string[];
  readOnly: boolean;
}) {
  const { timeline, properties } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const { model, speedRipple } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const tried = useSyncExternalStore(timeline.subscribe, () => timeline.speed.tried);
  const previewed = useSyncExternalStore(properties.subscribe, properties.getPreviewed);
  const contentId = useId();
  const folded = useFolded(SPEED_SECTION);
  const speedBox = useRef<HTMLDivElement>(null);
  useAsked(speedBox, folded);

  const timed = clips.flatMap((id) => {
    const box = model?.boxes.get(id);
    return state && box && isTimed(state, box.clip) && !isFrozen(box.clip) ? [box] : [];
  });
  const [first] = timed;
  if (!model || !first) return null;
  const { speed } = timeline;
  const shown = timed.map((box): ClipBox => tried?.model.boxes.get(box.id) ?? box);
  // Whether they differ is as it was when a drag started, also where it takes all to the same limit.
  const mixed = shared(timed.map(({ clip }) => speedOf(clip))) === undefined;
  const value = speedOf((mixed ? first : (shown[0] ?? first)).clip) ?? 1;
  const change = tried?.change;
  const by = mixed && change && "by" in change ? change.by : undefined;
  const length = shared(shown.map(({ start, end }) => frameAt(end - start, model.rate)));
  const backwards = shared(timed.map(({ clip }) => isReversed(clip)));

  const sounding = timed.filter(({ clip }) => SOUNDS.has(clip.source.kind));
  const keepsPitch = ({ id, clip }: ClipBox) => {
    const trial = previewed.get(id);
    const own = trial?.has(PITCH_PATH) ? trial.get(PITCH_PATH) : clip.properties?.[PITCH_PATH];
    return (own ?? BUILT_IN_PROPERTIES[PITCH_PATH]?.default) === true;
  };
  const pitched = shared(sounding.map(keepsPitch));

  /** Letting go of a drag writes what it shows; a number that was typed has to be possible. */
  const commit = (wanted: SpeedChange) => {
    if (speed.isDragging) speed.letGo(wanted);
    else speed.apply(wanted);
  };
  const numbered = (wanted: number, times: number | undefined): SpeedChange =>
    times === undefined ? { speed: wanted } : { by: times };
  // Clips that differ all go faster or slower by as much as the drag says.
  const dragged = (at: number, from: number) =>
    mixed ? { by: timesBetween(from, at) } : { speed: speedAtShare(at) };
  const label = t("property.speed.times");
  const mixedText = t("property.mixed");
  return (
    <section
      className={styles.object}
      aria-label={t("property.section.speed")}
      data-section={SPEED_SECTION}
      data-folded={folded || undefined}
    >
      <SectionHeading
        id={SPEED_SECTION}
        title={t("property.section.speed")}
        folded={folded}
        controls={contentId}
      />
      <div id={contentId} hidden={folded}>
        <div className={styles.row} role="group" aria-label={label}>
          <span className={styles.name}>{label}</span>
          <div ref={speedBox} className={`${styles.withSlider} ${styles.roomy}`}>
            <Slider
              label={label}
              at={speedShare(value)}
              text={by !== undefined ? formatTimes(by) : mixed ? mixedText : formatSpeed(value)}
              mixed={mixed}
              readOnly={readOnly}
              animated={false}
              tried={false}
              marks={SPEED_MARKS}
              follows
              pointerOnly
              onMove={(at, from) => speed.preview(dragged(at, from))}
              onLetGo={(at, from) => speed.letGo(dragged(at, from))}
              onCancel={() => speed.cancel()}
              onReset={() => {
                speed.cancel();
                speed.apply({ speed: 1 });
              }}
            />
            <NumberField
              label={label}
              spec={SPEC}
              value={value}
              automatic={false}
              several={mixed && "times"}
              mixed={mixed}
              moving={by === undefined ? undefined : { value: by, by }}
              placeholder={mixedText}
              readOnly={readOnly}
              animated={false}
              tried={false}
              onPreview={(wanted, times) => speed.preview(numbered(wanted, times))}
              onCommit={(wanted, times) => commit(numbered(wanted, times))}
              onCancel={() => speed.cancel()}
            />
          </div>
        </div>
        <LengthRow
          frames={length}
          rate={model.rate}
          readOnly={readOnly}
          onCommit={(frames) =>
            speed.apply({ duration: formatTime(frameTime(frames, model.rate)) })
          }
        />
        <div className={styles.toggles}>
          <Toggle
            icon={Rewind}
            label={t("property.speed.reverse")}
            usage={t("property.speed.help.reverse")}
            on={backwards}
            readOnly={readOnly}
            onClick={() => speed.apply({ reverse: backwards !== true })}
          />
          {sounding.length > 0 && (
            <Toggle
              icon={Music2}
              label={t("property.speed.preservePitch")}
              usage={t("property.speed.help.preservePitch")}
              on={pitched}
              readOnly={readOnly}
              onClick={() =>
                properties.commit(
                  sounding.map(({ id }) => ({
                    owner: { clip: id },
                    path: PITCH_PATH,
                    op: "set",
                    value: pitched !== true,
                  })),
                )
              }
            />
          )}
          <Toggle
            icon={ArrowRightToLine}
            label={t("property.speed.ripple")}
            usage={t("property.speed.help.ripple")}
            on={speedRipple}
            readOnly={readOnly}
            onClick={() => timeline.setSpeedRipple(!speedRipple)}
          />
        </div>
      </div>
    </section>
  );
}

/** Takes the keyboard to the number when people asked for a speed of their own, once it shows. */
function useAsked(box: { readonly current: HTMLElement | null }, folded: boolean): void {
  const { timeline } = useWorkbench();
  const unfold = useUnfold();
  const { speed } = timeline;
  const asking = useSyncExternalStore(speed.subscribeAsks, speed.isAsking);
  useEffect(() => {
    if (!asking) return;
    if (folded) {
      unfold([SPEED_SECTION]);
      return;
    }
    const input = box.current?.querySelector("input");
    if (!input) return;
    const take = () => {
      if (document.activeElement === input) return;
      input.scrollIntoView({ block: "nearest" });
      input.focus({ preventScroll: true });
    };
    // At once, for what people type right after the key. And again after a menu it was asked from
    // is gone, which takes the focus along, unless people went on in the field already.
    take();
    const answered = () => speed.answered();
    input.addEventListener("keydown", answered);
    const frame = requestAnimationFrame(() => {
      if (speed.isAsking()) take();
      answered();
    });
    return () => {
      input.removeEventListener("keydown", answered);
      cancelAnimationFrame(frame);
    };
  }, [asking, folded, unfold, box, speed]);
}

function Toggle({
  icon: Icon,
  label,
  usage,
  on,
  readOnly,
  onClick,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly usage: string;
  /** Undefined where the clips differ: a click turns it on for all of them. */
  readonly on: boolean | undefined;
  readonly readOnly: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Tip name={label} usage={usage}>
      <button
        type="button"
        className={styles.toggle}
        aria-label={label}
        aria-pressed={on ?? "mixed"}
        disabled={readOnly}
        onClick={onClick}
      >
        <Icon size={13} aria-hidden />
        <span>{label}</span>
      </button>
    </Tip>
  );
}

/** How long the clips are, which typing changes with their speed. */
function LengthRow({
  frames,
  rate,
  readOnly,
  onCommit,
}: {
  /** Undefined where they differ. */
  readonly frames: number | undefined;
  readonly rate: FrameRate;
  readonly readOnly: boolean;
  readonly onCommit: (frames: number) => void;
}) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const label = t("property.speed.length");
  const text = frames === undefined ? "" : formatTimecode(frames, rate);
  const commit = (given: string) => {
    setTyped(undefined);
    if (given.trim() === text) return;
    const wanted = parseTimecode(given, rate);
    setInvalid(wanted === undefined || wanted < 1);
    if (wanted !== undefined && wanted >= 1 && wanted !== frames) onCommit(wanted);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key !== "Escape" && event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter" && typed !== undefined) commit(event.currentTarget.value);
    else {
      setTyped(undefined);
      setInvalid(false);
    }
    event.currentTarget.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
  };
  return (
    <>
      <div className={styles.row} role="group" aria-label={label}>
        <span className={styles.name}>{label}</span>
        <input
          className={`${styles.text} ${styles.length}`}
          aria-label={label}
          aria-invalid={invalid || undefined}
          placeholder={t("property.mixed")}
          spellCheck={false}
          autoComplete="off"
          readOnly={readOnly}
          value={typed ?? text}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setTyped(event.currentTarget.value);
            setInvalid(false);
          }}
          onKeyDown={onKeyDown}
          onBlur={(event: FocusEvent<HTMLInputElement>) => {
            if (typed !== undefined) commit(event.currentTarget.value);
          }}
        />
      </div>
      {invalid && (
        <p className={styles.transitionInvalid} role="alert">
          {t("property.speed.lengthInvalid")}
        </p>
      )}
    </>
  );
}
