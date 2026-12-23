import { componentSpecOf, componentsOf, withComponent, isCubeName } from "@animaquill/core";
import type { PropertySpec, Value, ValueType } from "@animaquill/schema";
import { useRef, useState, type ComponentType, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "../app/Tip.tsx";
import type { PropertyRow } from "./inspect.ts";
import { partNameOf, optionNameOf } from "./names.ts";
import { NumberField, type MovingNumber } from "./NumberField.tsx";
import { Button } from "../parts/Button.tsx";
import { Select } from "../parts/Select.tsx";
import styles from "./PropertiesPanel.module.css";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { ColorField } from "../color/ColorPicker.tsx";
import { Slider } from "./Slider.tsx";
import type { ValueChange } from "./lines.ts";
import { formatNumber } from "./scrub.ts";
import { sliderScaleOf } from "./slider-scale.ts";

/** What a kind of value shows up as. All of them can read and write, none knows about a path. */
export interface ControlProps {
  readonly row: PropertyRow;
  readonly label: string;
  readonly readOnly: boolean;
  readonly onPreview: (value: Value, change?: ValueChange) => void;
  readonly onCommit: (value: Value, change?: ValueChange) => void;
  readonly onCancel: () => void;
  /**
   * Called when people start to pick a color from the screen, for what hides the colors that they
   * look for. What it gives is called once they are done.
   */
  readonly onPick?: (() => () => void) | undefined;
  /** It is about several clips: dragging says how far it went, which each goes from its own. */
  readonly several?: boolean | undefined;
  /** Those clips have different values. */
  readonly mixed?: boolean | undefined;
  /** There is little room: a color shows without its digits. */
  readonly compact?: boolean | undefined;
  /** What it is within its row, such as X, for a row with two of them. */
  readonly mark?: string | undefined;
  /** How a value without a control of its own reads, where that is said somewhere else as well. */
  readonly format?: (value: unknown) => string;
}

export function NumberControl(props: ControlProps & { moving?: MovingNumber | undefined }) {
  const { row, label, readOnly, onPreview, onCommit, onCancel, several, mixed, mark } = props;
  const { t } = useTranslation();
  return (
    <NumberField
      label={label}
      mark={mark}
      spec={row.spec}
      value={typeof row.value === "number" ? row.value : 0}
      automatic={row.automatic}
      several={several}
      mixed={mixed}
      placeholder={t(mixed ? "property.mixed" : "property.automatic")}
      animated={row.animated}
      tried={row.tried}
      moving={props.moving}
      readOnly={readOnly}
      onPreview={(value, by) => onPreview(value, { by })}
      onCommit={(value, by) => onCommit(value, { by })}
      onCancel={onCancel}
    />
  );
}

/** What a slider does with a number next to it, which goes along while the slider moves. */
export function useSliderMoves(
  { onPreview, onCommit, onCancel }: ControlProps,
  to: (at: number, from: number) => [number, ValueChange],
) {
  const [moving, setMoving] = useState<MovingNumber>();
  return {
    moving,
    moves: {
      onMove: (at: number, from: number) => {
        const [value, change] = to(at, from);
        setMoving({ value, by: change.by });
        onPreview(value, change);
      },
      onLetGo: (at: number, from: number) => {
        setMoving(undefined);
        onCommit(...to(at, from));
      },
      onCancel: () => {
        setMoving(undefined);
        onCancel();
      },
      onReset: (value: Value | undefined) => {
        setMoving(undefined);
        if (value === undefined) onCancel();
        else onCommit(value);
      },
    },
  };
}

/**
 * A number with a slider in front of it, for a row of the tab that is about it alone. A place in the
 * world has no slider: it can be anywhere. The keyboard goes to the number, which does it all.
 */
export function SliderControl(props: ControlProps) {
  const { row, label, readOnly, several, mixed } = props;
  const { t } = useTranslation();
  const { spec, value } = row;
  const scale = typeof value === "number" && !row.automatic ? sliderScaleOf(spec) : undefined;
  const { moving, moves } = useSliderMoves(props, (at, from) => {
    if (!scale || typeof value !== "number") return [0, {}];
    const next = scale.valueAt(at);
    // Clips that differ all go as far as the drag does, and others from the value they share.
    return [next, several ? { by: next - (mixed ? scale.valueAt(from) : value) } : {}];
  });
  if (!scale || typeof value !== "number") return <NumberControl {...props} />;
  return (
    <div className={styles.withSlider}>
      <Slider
        label={label}
        at={scale.shareOf(value)}
        text={mixed ? t("property.mixed") : formatNumber(value, spec)}
        mixed={mixed}
        readOnly={readOnly}
        animated={row.animated}
        tried={row.tried}
        mark={scale.mark}
        pointerOnly
        {...moves}
        onReset={() => moves.onReset(spec.default)}
      />
      <NumberControl {...props} moving={moving} />
    </div>
  );
}

function ChoiceControl({ row, label, readOnly, onCommit, mixed }: ControlProps) {
  const { t } = useTranslation();
  const { spec, value } = row;
  return (
    <select
      className={styles.choice}
      aria-label={label}
      disabled={readOnly}
      data-tried={row.tried || undefined}
      value={mixed ? "" : String(value)}
      onChange={(event) => onCommit(event.target.value)}
    >
      {mixed && (
        <option value="" disabled hidden>
          {t("property.mixed")}
        </option>
      )}
      {spec.options?.map((option) => (
        <option key={option} value={option}>
          {optionNameOf(t, spec, option)}
        </option>
      ))}
    </select>
  );
}

/** A switch goes the other way with a click. With keys that is a key at the playhead. */
function BooleanControl({ row, label, readOnly, onCommit, mixed = false }: ControlProps) {
  const { t } = useTranslation();
  const on = row.value === true && !mixed;
  return (
    <button
      type="button"
      role="switch"
      className={styles.switch}
      aria-label={label}
      aria-checked={mixed ? "mixed" : on}
      disabled={readOnly}
      data-tried={row.tried || undefined}
      onClick={() => onCommit(!on)}
    >
      {t(mixed ? "property.mixed" : on ? "property.on" : "property.off")}
    </button>
  );
}

/** A color. One of its own is not there until people pick it: the scene has what it starts with. */
function ColorControl(props: ControlProps) {
  const { row, label, readOnly, onPreview, onCommit, onCancel, mixed } = props;
  const { t } = useTranslation();
  return (
    <ColorField
      label={label}
      value={!mixed && typeof row.value === "string" ? row.value : undefined}
      placeholder={t(mixed ? "property.mixed" : "property.automatic")}
      readOnly={readOnly}
      tried={row.tried}
      compact={props.compact}
      onPick={props.onPick}
      onPreview={onPreview}
      onCommit={onCommit}
      onCancel={onCancel}
    />
  );
}

/**
 * A vector is one value with a number for each of its parts, so changing one part writes all of
 * them, with the others as they are. The parts are called as in the keyframe editor, and they are
 * numbers in the units of the vector there too.
 */
function VectorControl(props: ControlProps) {
  const { row, label, readOnly, onPreview, onCommit, onCancel, several, mixed } = props;
  const { t } = useTranslation();
  const { spec } = row;
  const values = Array.isArray(row.value) ? row.value : [];
  const withPart = (index: number, part: number) => withComponent(values, index, part);
  const partSpec = componentSpecOf(spec);
  return (
    <span className={styles.vector}>
      {componentsOf(spec).map((name, index) => (
        <NumberField
          key={name}
          label={`${label} ${partNameOf(name)}`}
          mark={partNameOf(name)}
          several={several}
          mixed={mixed}
          spec={partSpec}
          value={values[index] ?? 0}
          automatic={row.automatic}
          placeholder={t(mixed ? "property.mixed" : "property.automatic")}
          animated={row.animated}
          tried={row.tried}
          readOnly={readOnly || values.length <= index}
          onPreview={(part, by) => onPreview(withPart(index, part), { by, component: index })}
          onCommit={(part, by) => onCommit(withPart(index, part), { by, component: index })}
          onCancel={onCancel}
        />
      ))}
    </span>
  );
}

/** A list of any length only says how long it is. Code has numbers in there, not people. */
function NumbersValue({ row }: ControlProps) {
  const { t } = useTranslation();
  const count = Array.isArray(row.value) ? row.value.length : 0;
  return <span className={styles.plain}>{t("property.numbers", { count })}</span>;
}

/** A value as words: references by what they point at, lists by their numbers. */
function plainText(value: Value): string {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value !== "object") return String(value);
  if ("asset" in value) return value.asset;
  return value.string;
}

export function PlainValue({ row, format }: ControlProps) {
  const text = row.value === undefined ? "" : format ? format(row.value) : plainText(row.value);
  return (
    <span className={styles.plain} title={text}>
      {text}
    </span>
  );
}

/**
 * The color table of a `lut`: one of those that the project has, or one from a file, which the
 * project has from then on.
 */
export function ColorTableControl({ row, label, readOnly, onCommit }: ControlProps) {
  const { media, session } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const project = useProject(store);
  const chosen =
    typeof row.value === "object" && "asset" in row.value ? row.value.asset : undefined;
  const tables = Object.entries(project?.assets ?? {}).filter(([, { path }]) => isCubeName(path));
  const known = tables.some(([id]) => id === chosen);
  const pick = () =>
    void media.pickColorTable().then((asset) => {
      if (asset !== undefined && session.store === store) onCommit({ asset });
    });
  return (
    <span className={styles.file}>
      {(tables.length > 0 || chosen !== undefined) && (
        <Select
          size="small"
          className={styles.table}
          label={label}
          disabled={readOnly}
          value={chosen ?? ""}
          options={[
            ...(chosen === undefined ? [{ id: "", label: t("effect.noTable") }] : []),
            ...(chosen !== undefined && !known
              ? [{ id: chosen, label: t("effect.tableGone", { id: chosen }) }]
              : []),
            ...tables.map(([id, { name, path }]) => ({
              id,
              label: (name ?? path.slice(path.lastIndexOf("/") + 1)).replace(/\.cube$/i, ""),
            })),
          ]}
          onChange={(asset) => onCommit({ asset })}
        />
      )}
      <Button size="small" disabled={readOnly} onClick={pick}>
        {t("effect.importTable")}
      </Button>
    </span>
  );
}

/** Whether a text is a list, a line each, such as the data of a chart: it takes all of the width. */
export const isList = ({ type, default: start }: PropertySpec, value?: unknown): boolean =>
  type === "text" && [start, value].some((text) => typeof text === "string" && text.includes("\n"));

/**
 * Words, as high as they are long. The picture follows while people type, and it becomes one step
 * when they are done: Enter, or leaving the field. In a list Enter is the next line, and with Ctrl or
 * ⌘ it is done. Escape goes back to what was there. Words from the string tables only show here.
 */
function TextControl(props: ControlProps) {
  const { row, label, readOnly, onPreview, onCommit, onCancel, mixed } = props;
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string | undefined>(undefined);
  // What is typed right now, for the moment the field is left: state only has it after a render.
  const typing = useRef<string | undefined>(undefined);
  const value = mixed ? undefined : row.value;
  if (value !== undefined && typeof value !== "string") return <PlainValue {...props} />;
  const type = (text: string | undefined) => {
    typing.current = text;
    setTyped(text);
  };
  const shown = typed ?? value ?? "";
  const list = isList(row.spec, value);
  return (
    <span className={styles.words} data-text={shown} data-list={list || undefined}>
      <textarea
        rows={1}
        className={styles.text}
        aria-label={label}
        readOnly={readOnly}
        spellCheck={false}
        data-tried={row.tried || undefined}
        // Undo in it means the project until people type, see `KeybindingService`.
        data-untouched={typed === undefined ? "" : undefined}
        {...(mixed && { placeholder: t("property.mixed") })}
        value={shown}
        onChange={(event) => {
          const text = event.target.value;
          type(text);
          // The letters on the way to a Chinese word are not what people mean.
          if (!(event.nativeEvent as InputEvent).isComposing) onPreview(text);
        }}
        onCompositionEnd={(event) => onPreview(event.currentTarget.value)}
        onBlur={() => {
          const text = typing.current;
          type(undefined);
          if (text === undefined) return;
          if (text === (value ?? "")) onCancel();
          else onCommit(text);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            if (typing.current !== undefined) onCancel();
            type(undefined);
          } else {
            const isDone = list ? event.ctrlKey || event.metaKey : !event.shiftKey;
            if (event.key !== "Enter" || !isDone) return;
            event.preventDefault();
          }
          event.currentTarget.blur();
        }}
      />
    </span>
  );
}

/** A value is shown by its type, so a new property needs no new control. */
export const CONTROLS: Partial<Record<ValueType, ComponentType<ControlProps>>> = {
  number: NumberControl,
  angle: NumberControl,
  choice: ChoiceControl,
  boolean: BooleanControl,
  text: TextControl,
  color: ColorControl,
  font: TextControl,
  vec2: VectorControl,
  vec3: VectorControl,
  vec4: VectorControl,
  numbers: NumbersValue,
};

interface RowButtonProps {
  readonly name: string;
  readonly usage: string;
  readonly unavailable: boolean;
  readonly pressed?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

export function RowButton({
  name,
  usage,
  unavailable,
  pressed,
  onClick,
  children,
}: RowButtonProps) {
  return (
    <Tip name={name} usage={usage}>
      <button
        type="button"
        className={styles.rowButton}
        aria-label={name}
        // Not `disabled`: a disabled button gets no mouse events, and it still has to explain itself.
        {...(unavailable ? { "aria-disabled": true } : {})}
        {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
        onClick={() => {
          if (!unavailable) onClick();
        }}
      >
        {children}
      </button>
    </Tip>
  );
}
