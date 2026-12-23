import { ChevronLeft, ChevronRight, Diamond, RotateCcw } from "lucide-react";
import { memo, useMemo, useSyncExternalStore, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AiChangeDot } from "../app/AiDot.tsx";
import { useWorkbench } from "../app/context.ts";
import { asksProperties } from "../workbench/ai-menu.ts";
import { usePropertyMenu } from "../keyframes/PropertyMenu.tsx";
import {
  effectOfPath,
  effectPath,
  type PropertySpec,
  BUILT_IN_PROPERTIES,
} from "@animaquill/schema";
import {
  ColorTableControl,
  CONTROLS,
  PlainValue,
  RowButton,
  SliderControl,
  isList,
} from "./controls.tsx";
import { areOnKeys, keyEdits } from "./inspect.ts";
import { useRowOf } from "./in-hand.ts";
import { lineEdits, merged, type Cell, type Line, type LinePart, type Merged } from "./lines.ts";
import { fullNameOf, groupOf, nameOf } from "./names.ts";
import styles from "./PropertiesPanel.module.css";
import type { PropertyRows } from "./rows.ts";
import type { PropertyWriter } from "./writer.ts";
import { PanControl, VolumeControl } from "./SoundControls.tsx";
import { ThemeControl, picksTheme } from "./ThemeControl.tsx";
import { FontControl } from "../text/FontPicker.tsx";
import { AlignControl, PlaceControl } from "../text/TextRowControls.tsx";
import type { ClipPropertyEdit } from "@animaquill/core";

/** The volume and the pan of sound have controls of their own; the rest go by the type of value. */
function controlOf({ spec }: LinePart, alone: boolean) {
  if (spec.path === "audio.volume") return VolumeControl;
  if (spec.path === "audio.pan") return PanControl;
  if (picksTheme(spec)) return ThemeControl;
  if (spec.path === "text.align") return AlignControl;
  if (spec.path === "text.place") return PlaceControl;
  if (spec.type === "font") return FontControl;
  if (alone && (spec.type === "number" || spec.type === "angle")) return SliderControl;
  if (spec.type === "asset" && effectOfPath(spec.path)) return ColorTableControl;
  return CONTROLS[spec.type] ?? PlainValue;
}

/** What one control shows of its property, on all the clips it is about. */
function mergedOf(rows: PropertyRows, { cells }: LinePart): Merged | undefined {
  const all = cells.flatMap(({ clip, spec }) => rows.inspect(clip, spec) ?? []);
  return all.length === cells.length ? merged(all) : undefined;
}

/**
 * What taking a color from the screen does first: the screen behind somebody is what people look for,
 * so it shows while they pick the color to key out.
 */
function pickingOf(
  rows: PropertyRows,
  { cells }: LinePart,
  properties: Pick<PropertyWriter, "preview" | "cancel">,
): (() => () => void) | undefined {
  const keyed = cells.flatMap(({ clip, spec }) => {
    const of = effectOfPath(spec.path);
    if (of?.parameter !== "color" || !rows.keysOut(clip, of.effect)) return [];
    return [{ clip, path: effectPath(of.effect, "tolerance") }];
  });
  if (keyed.length === 0) return undefined;
  return () => {
    properties.preview(
      keyed.map(({ clip, path }) => ({ owner: { clip }, path, op: "set" as const, value: 0 })),
    );
    return () => properties.cancel();
  };
}

const MOVED = ["transform.x", "transform.y"].map(
  (path) => BUILT_IN_PROPERTIES[path] as PropertySpec,
);

/** What puts texts right at their place, however far people dragged them from it. */
const unmoved = (rows: PropertyRows, { cells }: LinePart): readonly ClipPropertyEdit[] =>
  cells.flatMap(({ clip }) =>
    MOVED.flatMap((spec) => {
      const now = rows.inspect(clip, spec);
      if (!now || now.blocked !== undefined || now.row.stored === undefined) return [];
      return [{ owner: { clip }, path: spec.path, op: "clear" as const }];
    }),
  );

/** The properties of some clips that can change now, as they are at the playhead. */
const changeable = (rows: PropertyRows, cells: readonly Cell[]) =>
  cells.flatMap(({ clip, spec }) => {
    const inspected = rows.inspect(clip, spec);
    return inspected && inspected.blocked === undefined ? [{ clip, spec, inspected }] : [];
  });

/**
 * A row of the properties tab: a property, or two numbers that are one thing, of one clip or of
 * several. It follows the playhead by itself, as far as what it shows changes: playing goes through
 * here with every frame, and most rows stay the same.
 */
export const LineRow = memo(function LineRow({
  rows,
  line,
  ownMarks = false,
}: {
  rows: PropertyRows;
  line: Line;
  /** Marks what a caption says itself, where the rest is as its track says. */
  ownMarks?: boolean;
}) {
  const { properties, fieldFocus } = useWorkbench();
  const { t } = useTranslation();
  const { parts, startsGroup } = line;
  const element = useRef<HTMLDivElement>(null);
  const cells = useMemo(() => parts.flatMap((part) => part.cells), [parts]);
  useSyncExternalStore(rows.subscribeFor(cells.length), () =>
    cells.map(({ clip, spec }) => rows.signatureOf(clip, spec)).join("\n"),
  );
  const [{ spec }] = parts;
  const { group } = spec;
  const alone = parts.length === 1;
  const groupName = group === undefined ? undefined : groupOf(t, group);
  const labelOf = (part: LinePart) => fullNameOf(t, part.spec);
  const name = alone ? nameOf(t, spec) : (groupName ?? "");
  const label = alone ? labelOf(parts[0]) : name;
  const menu = usePropertyMenu(label, cells);
  const inRow = useRowOf(cells);
  const asks = useMemo(() => {
    // Clips of a kind have the same properties: each is named once.
    const names = new Map<PropertySpec, string>();
    const named = (one: PropertySpec) => {
      const known = names.get(one) ?? fullNameOf(t, one);
      names.set(one, known);
      return known;
    };
    return asksProperties(
      cells.map(({ clip, spec: one }) => ({ clip, path: one.path, name: named(one) })),
    );
  }, [cells, t]);

  // Something was just made whose words people type next, see `FieldFocus`.
  const [first] = parts[0].cells;
  const asked = useSyncExternalStore(fieldFocus.subscribe, () =>
    fieldFocus.isAsked(first.clip, first.spec.path),
  );
  useEffect(() => {
    const field = element.current?.querySelector<HTMLTextAreaElement>("textarea, input");
    if (!asked || !field) return;
    field.focus();
    field.select();
    fieldFocus.done();
  }, [asked, fieldFocus]);

  const shown = parts.flatMap((part) => {
    const all = mergedOf(rows, part);
    return all ? [{ part, all }] : [];
  });
  if (shown.length < parts.length) return null;
  const everywhere = cells.flatMap(({ clip, spec: one }) => {
    const inspected = rows.inspect(clip, one);
    return inspected ? [{ clip, inspected }] : [];
  });
  // What the diamond is about: clips that cannot change have no say while others can.
  const able = everywhere.filter(({ inspected }) => inspected.blocked === undefined);
  const blocked = shown.every(({ all }) => all.blocked !== undefined);
  const each = shown.map(({ all }) => all.row);
  const tried = each.some((row) => row.tried);
  const list = alone && isList(spec, each[0]?.value);
  // What scenes say in brackets behind a name is how to write it. A list has the room to show that,
  // and elsewhere the name does not get cut off for it.
  const named = alone && spec.name !== undefined;
  const [, bare = name, more = ""] = named ? (/^(.+?)[（(](.+)[）)]$/.exec(name) ?? []) : [];
  const own = ownMarks && each.some((row) => row.stored !== undefined);
  const stops = (pick: "previousKey" | "nextKey") =>
    each.flatMap((row) => (row.animated ? (row[pick] ?? []) : []));
  const [before, after] = [stops("previousKey"), stops("nextKey")];

  return (
    <>
      {startsGroup !== undefined && (
        <p className={styles.groupName} aria-hidden="true">
          {groupOf(t, startsGroup)}
        </p>
      )}
      <div
        ref={element}
        className={styles.row}
        role="group"
        data-wide={list || undefined}
        aria-label={label}
        data-tried={tried || undefined}
        data-readonly={blocked || undefined}
        {...inRow}
        {...asks}
        onContextMenu={(event) => {
          event.preventDefault();
          menu.open(event);
        }}
      >
        <AiChangeDot cells={cells} name={label} beside />
        <span
          className={styles.name}
          data-own={named || undefined}
          data-apart={own || undefined}
          title={name}
        >
          {bare}
          {list && more && <span className={styles.format}>{more}</span>}
        </span>
        <div className={styles.cell} data-parts={parts.length}>
          {shown.map(({ part, all }) => {
            const Control = controlOf(part, alone);
            return (
              <Control
                key={part.spec.path}
                row={all.row}
                label={labelOf(part)}
                mark={alone ? undefined : nameOf(t, part.spec)}
                several={part.cells.length > 1}
                mixed={all.mixed}
                readOnly={all.blocked !== undefined}
                onPreview={(value, change) =>
                  properties.preview(lineEdits(line, part, rows.inspect, value, change))
                }
                // The track can get locked while a value is still in somebody's hands.
                onCommit={(value, change) => {
                  const edits = [
                    ...lineEdits(line, part, rows.inspect, value, change),
                    ...(part.spec.path === "text.place" ? unmoved(rows, part) : []),
                  ];
                  if (edits.length === 0) properties.cancel();
                  else properties.commit(edits);
                }}
                onCancel={() => properties.cancel()}
                onPick={pickingOf(rows, part, properties)}
              />
            );
          })}
        </div>
        <LineButtons
          rows={rows}
          cells={cells}
          animated={each.some((row) => row.animated)}
          onKey={areOnKeys(able.length > 0 ? able : everywhere)}
          previousKey={before.length > 0 ? Math.max(...before) : undefined}
          nextKey={after.length > 0 ? Math.min(...after) : undefined}
          canKey={!blocked && each.some((row) => row.value !== undefined)}
          canReset={!blocked && each.some((row) => row.stored !== undefined)}
          toTrack={ownMarks}
        />
      </div>
      {each.some((row) => row.changedElsewhere) && (
        <p className={styles.elsewhere}>{t("trial.changedElsewhere")}</p>
      )}
      {menu.element}
    </>
  );
});

interface LineButtonsProps {
  readonly rows: PropertyRows;
  readonly cells: readonly Cell[];
  readonly animated: boolean;
  readonly onKey: boolean;
  readonly previousKey: number | undefined;
  readonly nextKey: number | undefined;
  readonly canKey: boolean;
  readonly canReset: boolean;
  /** Going back is to what the track of captions says. */
  readonly toTrack: boolean;
}

/**
 * The buttons of a row, which stay the same while its value changes: playing changes values with
 * every frame, and keys only now and then. The arrows are there with keys to go to, and going back to
 * the default with something to go back from; their places stay, so that nothing moves.
 */
const LineButtons = memo(function LineButtons(props: LineButtonsProps) {
  const { rows, cells, animated, onKey, previousKey, nextKey, canKey, canReset, toTrack } = props;
  const { properties, timeline } = useWorkbench();
  const { t } = useTranslation();
  const slot = <span className={styles.buttonSlot} />;
  return (
    <div className={styles.rowButtons}>
      {cells[0]?.spec.animatable !== false && (
        <>
          {animated ? (
            <RowButton
              name={t("property.previousKey")}
              usage={t("property.help.previousKey")}
              unavailable={previousKey === undefined}
              onClick={() => timeline.seek(previousKey as number)}
            >
              <ChevronLeft size={13} />
            </RowButton>
          ) : (
            slot
          )}
          <RowButton
            name={onKey ? t("property.removeKey") : t("property.addKey")}
            usage={animated ? t("property.help.key") : t("property.help.firstKey")}
            unavailable={!canKey}
            pressed={onKey}
            onClick={() => {
              const { away, edits } = keyEdits(changeable(rows, cells), timeline.shownFrame);
              properties.commitAt(away, edits);
            }}
          >
            <Diamond
              size={12}
              className={animated ? styles.keyed : undefined}
              {...(onKey ? { fill: "currentColor" } : {})}
            />
          </RowButton>
          {animated ? (
            <RowButton
              name={t("property.nextKey")}
              usage={t("property.help.nextKey")}
              unavailable={nextKey === undefined}
              onClick={() => timeline.seek(nextKey as number)}
            >
              <ChevronRight size={13} />
            </RowButton>
          ) : (
            slot
          )}
        </>
      )}
      {canReset ? (
        <RowButton
          name={t(toTrack ? "property.resetToTrack" : "property.reset")}
          usage={toTrack ? "" : t("property.help.reset")}
          unavailable={false}
          onClick={() =>
            properties.commit(
              changeable(rows, cells).flatMap(({ clip, spec, inspected }) =>
                inspected.row.stored === undefined
                  ? []
                  : [{ owner: { clip }, path: spec.path, op: "clear" }],
              ),
            )
          }
        >
          <RotateCcw size={12} />
        </RowButton>
      ) : (
        slot
      )}
    </div>
  );
});
