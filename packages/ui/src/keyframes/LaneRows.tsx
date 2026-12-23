import {
  componentOf,
  componentSpecOf,
  withComponent,
  type PropertyNode,
  type TreeNode,
} from "@animaquill/core";
import type { Value } from "@animaquill/schema";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Diamond,
  FoldVertical,
  Pin,
  PinOff,
  TriangleAlert,
  UnfoldVertical,
  Waves,
} from "lucide-react";
import { memo, useCallback, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { PopupMenu } from "../parts/Menu.tsx";
import { Tip } from "../app/Tip.tsx";
import { useWorkbench } from "../app/context.ts";
import { CONTROLS, PlainValue, RowButton } from "../properties/controls.tsx";
import { formatNumber } from "../properties/scrub.ts";
import {
  keyEdit,
  writeEdit,
  type InspectedProperty,
  type PropertyRow,
} from "../properties/inspect.ts";
import type { ClipBox } from "../timeline/model.ts";
import type { KeyArea } from "./area.ts";
import type { KeyedObject } from "./editor.ts";
import { NoiseBubble } from "./KeyPopups.tsx";
import { firstLaneBelow, type Lane } from "./lanes.ts";
import { extendMenuGroup } from "./shaking.ts";
import { holdsProperties } from "../workbench/hands.ts";
import styles from "./LaneRows.module.css";
import { AiChangeDot, AiGroupDot } from "../app/AiDot.tsx";

/** Where a value comes from, which is not the same as what it is. */
export type ValueSource = "trial" | "override" | "keys" | "value" | "default";

export function sourceOf({ tried, animated, stored }: PropertyRow): ValueSource {
  if (tried) return "trial";
  if (animated) return "keys";
  return stored === undefined ? "default" : "value";
}

/** The paths of all properties under a row. */
const pathsIn = (node: TreeNode): readonly string[] =>
  node.kind === "property" ? [node.spec.path] : node.children.flatMap(pathsIn);

/** How far each level of the list goes in. */
const INDENT = 12;
/** A few lanes more than show, so that scrolling does not show them being made. */
const EXTRA_LANES = 4;

/** What the lanes on screen are, as text, because that is what can tell two moments apart. */
function visibleRange(area: KeyArea): string {
  const lanes = area.getLanes();
  const first = firstLaneBelow(lanes, area.laneY(0));
  const last = firstLaneBelow(lanes, area.laneY(area.screenHeight));
  return `${Math.max(first - EXTRA_LANES, 0)} ${last + EXTRA_LANES + 1}`;
}

function SourceMark({ source }: { source: ValueSource }) {
  const { t } = useTranslation();
  const text = t(`keyframes.source.${source}`);
  return (
    <Tip name={t("keyframes.source.label")} usage={text}>
      <span
        className={styles.source}
        role="img"
        aria-label={`${t("keyframes.source.label")}：${text}`}
        data-source={source}
      />
    </Tip>
  );
}

interface PropertyControlsProps {
  readonly area: KeyArea;
  readonly box: ClipBox;
  readonly node: PropertyNode;
  readonly label: string;
  /** The part of a vector the row is about. Its keys are those of the vector. */
  readonly component?: number | undefined;
}

interface ValueControlProps extends PropertyControlsProps {
  /**
   * Only what the value is, without fields: a vector with its parts open has a field for each part
   * in their own rows, and in its own row they would be too narrow to read.
   */
  readonly summary?: boolean;
}

/** What a control shows of one part of a vector: a number in the units of the vector. */
function partRowOf(row: PropertyRow, component: number): PropertyRow {
  const value = row.value === undefined ? undefined : componentOf(row.value, component);
  return { ...row, spec: componentSpecOf(row.spec), value: value as number | undefined };
}

/**
 * Follows what a row shows of its property, as far as `signature` says. A row re-renders for what it
 * shows and not for every frame: playing goes through here all the time, and most rows stay the same.
 */
function useInspected(
  { area: { keyframes }, box, node }: PropertyControlsProps,
  signature: (inspected: InspectedProperty) => unknown,
): InspectedProperty | undefined {
  const read = () => keyframes.inspect(box, node.spec);
  useSyncExternalStore(keyframes.subscribeView, () => {
    const inspected = read();
    return inspected && JSON.stringify(signature(inspected));
  });
  return read();
}

/**
 * The value of a row. A part of a vector is a number of its own, and changing it writes the vector
 * with that one number changed, the way the properties tab does it.
 */
function ValueControl(props: ValueControlProps) {
  const { area, box, node, label, component, summary } = props;
  const { properties } = useWorkbench();
  const inspected = useInspected(props, ({ row, blocked }) => [
    row.value,
    row.automatic,
    row.animated,
    row.tried,
    blocked,
  ]);
  if (!inspected) return null;
  const { row, blocked } = inspected;
  if (summary) return <VectorSummary row={row} />;
  const shown = component === undefined ? row : partRowOf(row, component);
  const readOnly = blocked !== undefined || shown.value === undefined;
  const Control =
    (component === undefined ? CONTROLS[node.spec.type] : CONTROLS.number) ?? PlainValue;
  /** What a change writes, for the moment it happens. Its key can be somewhere else by then. */
  const edit = (value: Value) => {
    const now = area.keyframes.inspect(box, node.spec) ?? inspected;
    const whole =
      component === undefined || now.row.value === undefined
        ? value
        : withComponent(now.row.value, component, value as number);
    return writeEdit(box.id, now.row, now.time, whole);
  };
  return (
    <span className={styles.value} data-readonly={readOnly || undefined}>
      <Control
        row={shown}
        label={label}
        readOnly={readOnly}
        // As it reads on its band.
        format={(value) => area.keyframes.labelOfValue(node.spec, value)}
        onPreview={(number) => properties.preview([edit(number)])}
        // The playhead can leave the clip while a value is still in somebody's hands.
        onCommit={(number) => {
          if (area.keyframes.inspect(box, node.spec)?.blocked) properties.cancel();
          else properties.commit([edit(number)]);
        }}
        onCancel={() => properties.cancel()}
      />
    </span>
  );
}

/** The numbers of a vector as they read in the fields of its parts, one after the other. */
function VectorSummary({ row }: { row: PropertyRow }) {
  const { value, spec } = row;
  const part = componentSpecOf(spec);
  const text = Array.isArray(value)
    ? value
        .map((number) => (typeof number === "number" ? formatNumber(number, part) : ""))
        .join(", ")
    : "";
  return (
    <span className={styles.value} data-summary>
      <span className={styles.summary} title={text}>
        {text}
      </span>
    </span>
  );
}

function ValueMarks(props: PropertyControlsProps) {
  const { t } = useTranslation();
  const inspected = useInspected(props, ({ row }) => [sourceOf(row), row.changedElsewhere]);
  if (!inspected) return null;
  const { row } = inspected;
  return (
    <>
      <SourceMark source={sourceOf(row)} />
      {row.changedElsewhere && (
        <Tip name={t("trial.changedElsewhere")} usage={t("trial.conflictsHelp")}>
          <span className={styles.elsewhere} role="img" aria-label={t("trial.changedElsewhere")}>
            <TriangleAlert size={11} />
          </span>
        </Tip>
      )}
    </>
  );
}

function KeyButtons(props: PropertyControlsProps) {
  const { area, box, node } = props;
  const { properties, timeline } = useWorkbench();
  const { t } = useTranslation();
  const inspected = useInspected(props, ({ row, blocked }) => [
    row.keyTime,
    row.previousKey,
    row.nextKey,
    row.animated,
    row.value === undefined,
    blocked,
  ]);
  if (!inspected) return null;
  const { row, blocked } = inspected;
  const { animated, keyTime, previousKey, nextKey } = row;
  const onKey = keyTime !== undefined;
  const canKey = blocked === undefined && row.value !== undefined;
  const toggleKey = () => {
    const now = area.keyframes.inspect(box, node.spec);
    const key = now && keyEdit(box.id, now.row, now.time);
    if (key) properties.commit([key]);
  };
  return (
    <div className={styles.buttons}>
      <RowButton
        name={t("property.previousKey")}
        usage={t("property.help.previousKey")}
        unavailable={previousKey === undefined}
        onClick={() => timeline.seek(previousKey as number)}
      >
        <ChevronLeft size={13} />
      </RowButton>
      <RowButton
        name={onKey ? t("property.removeKey") : t("property.addKey")}
        usage={animated ? t("property.help.key") : t("property.help.firstKey")}
        unavailable={!canKey}
        pressed={onKey}
        onClick={toggleKey}
      >
        <Diamond
          size={12}
          className={animated ? styles.keyed : undefined}
          {...(onKey ? { fill: "currentColor" } : {})}
        />
      </RowButton>
      <RowButton
        name={t("property.nextKey")}
        usage={t("property.help.nextKey")}
        unavailable={nextKey === undefined}
        onClick={() => timeline.seek(nextKey as number)}
      >
        <ChevronRight size={13} />
      </RowButton>
    </div>
  );
}

/**
 * The diamond of an object: keys every property under it at the playhead, or takes them all away
 * when all of them have one there. It sits where the diamonds of its properties are.
 */
function ObjectKeyButton({
  area,
  box,
  node,
  label,
}: {
  area: KeyArea;
  box: ClipBox;
  node: KeyedObject;
  label: string;
}) {
  const { keyframes } = area;
  const { t } = useTranslation();
  const state = useSyncExternalStore(keyframes.subscribeView, () => {
    const keys = keyframes.objectKeyEdits(box.id, node);
    if (!keys) return "none";
    return keys.all ? "all" : keys.edits.length < keys.count ? "some" : "empty";
  });
  const all = state === "all";
  const name = t(all ? "keyframes.objectKey.remove" : "keyframes.objectKey.add", { name: label });
  return (
    <div className={styles.buttons}>
      <span className={styles.buttonSlot} />
      <RowButton
        name={name}
        usage=""
        unavailable={state === "none"}
        pressed={all}
        onClick={() => keyframes.toggleObjectKeys(box.id, node)}
      >
        <Diamond
          size={12}
          className={state === "all" || state === "some" ? styles.keyed : undefined}
          {...(all ? { fill: "currentColor" } : {})}
        />
      </RowButton>
      <span className={styles.buttonSlot} />
    </div>
  );
}

function Pinning({ area, lane, label }: { area: KeyArea; lane: Lane; label: string }) {
  const { keyframes } = area;
  const { t } = useTranslation();
  const { pinned } = useSyncExternalStore(keyframes.subscribe, keyframes.getSnapshot);
  const isPinned = pinned.has(lane.id);
  const Icon = isPinned ? PinOff : Pin;
  const name = t(isPinned ? "keyframes.unpin" : "keyframes.pin", { name: label });
  return (
    <span className={styles.pin} data-pinned={isPinned || undefined}>
      <RowButton
        name={name}
        usage={t("keyframes.pinHelp")}
        unavailable={false}
        pressed={isPinned}
        onClick={() => keyframes.togglePin(lane.id)}
      >
        <Icon size={12} />
      </RowButton>
    </span>
  );
}

/** Moving less than this from where the edge was pressed is a click, as on the timeline. */
const EDGE_CLICK = 4;

/** Where a row made taller is pulled to another height, at its bottom edge. */
function TallEdge({
  area,
  box,
  node,
  label,
  component,
  height,
}: PropertyControlsProps & { height: number }) {
  const { t } = useTranslation();
  const start = useRef<{ readonly y: number; readonly height: number; moved: boolean } | undefined>(
    undefined,
  );
  const { keyframes } = area;
  const { path } = node.spec;
  return (
    <div
      className={styles.tallEdge}
      role="separator"
      aria-orientation="horizontal"
      aria-label={t("keyframes.resizeRow", { name: label })}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        // From the height it shows, which rows that are taller as a whole can make more.
        start.current = { y: event.clientY, height, moved: false };
      }}
      onPointerMove={(event) => {
        const from = start.current;
        const by = from ? event.clientY - from.y : 0;
        // A click, or a hand that shakes a little, leaves the height it keeps as it is.
        if (!from || (!from.moved && Math.abs(by) < EDGE_CLICK)) return;
        from.moved = true;
        keyframes.setTallHeight(box.id, path, from.height + by, component);
      }}
      onPointerUp={() => {
        start.current = undefined;
      }}
      onPointerCancel={() => {
        start.current = undefined;
      }}
    />
  );
}

/** Makes one row taller, and back. */
function TallButton({ area, box, node, label, component }: PropertyControlsProps) {
  const { t } = useTranslation();
  const { keyframes } = area;
  const { path } = node.spec;
  const tall = useSyncExternalStore(keyframes.subscribeView, () =>
    keyframes.isTall(box.id, path, component),
  );
  const name = t(tall ? "keyframes.untall" : "keyframes.tall", { name: label });
  return (
    <Tip name={name} usage={t("keyframes.tallHelp")}>
      <button
        type="button"
        className={styles.chevron}
        aria-label={name}
        aria-pressed={tall}
        data-tall={tall || undefined}
        onClick={() => keyframes.toggleTall(box.id, path, component)}
      >
        {tall ? <FoldVertical size={12} /> : <UnfoldVertical size={12} />}
      </button>
    </Tip>
  );
}

interface LaneRowProps {
  readonly area: KeyArea;
  readonly lane: Lane;
  /** Whether a row can stay in the list no matter where the playhead is. */
  readonly canPin: boolean;
}

const LaneRow = memo(function LaneRow({ area, lane, canPin }: LaneRowProps) {
  const { keyframes } = area;
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { trials, properties } = workbench;
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number }>();
  // Where the bubble of shaking points, while it is open.
  const [shakingAt, setShakingAt] = useState<DOMRect>();
  const { node, open, canOpen, box } = lane;
  const isProperty = node.kind === "property";
  const shakes = useSyncExternalStore(
    keyframes.subscribeView,
    () =>
      isProperty && box !== undefined && keyframes.shakingOf(box.id, node.spec.path) !== undefined,
  );
  const name = keyframes.nameOfLane(lane);
  const label = keyframes.labelOf(lane);
  const component = lane.component?.index;
  const tried = useSyncExternalStore(
    keyframes.subscribeView,
    () => isProperty && box !== undefined && keyframes.isTried(box.id, node.spec.path),
  );
  const chevronName = t(open ? "keyframes.close" : "keyframes.open", { name: label });
  // Keys that nothing describes can go somewhere that does, or away.
  const orphan = isProperty && node.orphan === true && box !== undefined;
  const changeable = box !== undefined && keyframes.canMove(box.id);

  const closeShaking = useCallback(() => setShakingAt(undefined), []);

  const selectKeys = (event: MouseEvent) => {
    area.selectLane(lane, event.shiftKey || event.ctrlKey || event.metaKey);
  };

  return (
    <div
      className={styles.lane}
      role="treeitem"
      aria-level={lane.depth + 1}
      aria-label={label}
      {...(canOpen ? { "aria-expanded": open } : {})}
      data-kind={node.kind}
      data-tried={tried || undefined}
      data-tall={lane.tall || undefined}
      style={{ top: lane.top, height: lane.height }}
      {...(isProperty && box
        ? {
            ...holdsProperties(box.id),
            onFocusCapture: () => properties.noteProperty(box.id, node.spec),
            onPointerDownCapture: () => properties.noteProperty(box.id, node.spec),
          }
        : {})}
      onContextMenu={(event) => {
        if (!isProperty || !box) return;
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div
        className={styles.line}
        style={{ height: lane.keyHeight, paddingLeft: lane.depth * INDENT + 2 }}
      >
        {canOpen ? (
          <button
            type="button"
            className={styles.chevron}
            aria-label={chevronName}
            aria-expanded={open}
            onClick={() => area.toggleLane(lane)}
          >
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        ) : node.kind === "property" && box ? (
          <TallButton area={area} box={box} node={node} label={label} component={component} />
        ) : (
          <span className={styles.noChevron} />
        )}
        {/* The rest of the room after the name selects too, as the name did when it had all of it. */}
        <span
          className={styles.title}
          onClick={(event) => {
            if (event.target === event.currentTarget) selectKeys(event);
          }}
        >
          {box &&
            (node.kind === "property"
              ? component === undefined && (
                  <AiChangeDot clip={box.id} spec={node.spec} name={label} />
                )
              : !open && <AiGroupDot clip={box.id} paths={pathsIn(node)} />)}
          <button type="button" className={styles.name} title={label} onClick={selectKeys}>
            {name}
          </button>
          {shakes && (
            <Tip name={t("keyframes.noise.title")} usage="">
              <button
                type="button"
                className={styles.shakes}
                aria-label={t("keyframes.noise.mark", { name: label })}
                aria-haspopup="dialog"
                onClick={(event) => setShakingAt(event.currentTarget.getBoundingClientRect())}
              >
                <Waves size={11} />
              </button>
            </Tip>
          )}
        </span>
        {node.kind === "property" && box && (
          <>
            <ValueControl
              area={area}
              box={box}
              node={node}
              label={label}
              component={component}
              summary={canOpen && open}
            />
            <ValueMarks area={area} box={box} node={node} label={label} />
            <KeyButtons area={area} box={box} node={node} label={label} />
          </>
        )}
        {(node.kind === "clip" || (node.kind === "object" && !node.orphans)) && box && (
          <ObjectKeyButton area={area} box={box} node={node} label={label} />
        )}
        {canPin && (node.kind === "clip" || (node.kind === "object" && !node.orphans)) && (
          <Pinning area={area} lane={lane} label={label} />
        )}
      </div>
      {lane.tall && node.kind === "property" && box && (
        <TallEdge
          area={area}
          box={box}
          node={node}
          label={label}
          component={component}
          height={lane.height}
        />
      )}
      {menu && box && node.kind === "property" && (
        <PopupMenu
          label={label}
          x={menu.x}
          y={menu.y}
          groups={[
            extendMenuGroup(t, {
              type: node.spec.type,
              extend: keyframes.extendOf(box.id, node.spec.path),
              shaking: keyframes.shakingOf(box.id, node.spec.path) !== undefined,
              changeable,
              hasValue: keyframes.canStartShaking(box.id, node.spec.path),
              setExtend: (side, mode) => keyframes.setExtend(box.id, node.spec.path, side, mode),
              shake: () => {
                keyframes.shake(box.id, node.spec.path);
                setShakingAt(new DOMRect(menu.x, menu.y, 0, 0));
              },
            }),
            ...(orphan
              ? [
                  [
                    {
                      id: "connect",
                      label: t("keyframes.connect.action"),
                      disabled: !changeable,
                      run: () => void workbench.connectProperty(box.id, node.spec.path),
                    },
                    {
                      id: "remove",
                      label: t("keyframes.connect.remove"),
                      disabled: !changeable,
                      run: () =>
                        properties.commit([
                          { owner: { clip: box.id }, path: node.spec.path, op: "clear" },
                        ]),
                    },
                  ],
                ]
              : []),
            ...(tried
              ? [
                  [
                    {
                      id: "discard",
                      label: t("trial.discardProperty"),
                      run: () => trials.discardProperty(box.id, node.spec.path),
                    },
                  ],
                ]
              : []),
          ]}
          onClose={() => setMenu(undefined)}
        />
      )}
      {shakingAt && box && node.kind === "property" && (
        <NoiseBubble
          keyframes={keyframes}
          clip={box.id}
          spec={node.spec}
          anchor={shakingAt}
          onClose={closeShaking}
        />
      )}
    </div>
  );
});

/** The left side of lanes on screen, wherever they are. Lanes are placed by their own height. */
export function LaneRows({ area, canPin = false }: { area: KeyArea; canPin?: boolean }) {
  const lanes = useSyncExternalStore(area.subscribeLanes, area.getLanes);
  const range = useSyncExternalStore(area.keyframes.subscribeView, () => visibleRange(area));
  const [first = 0, last = 0] = range.split(" ").map(Number);
  return lanes
    .slice(first, last)
    .map((lane) => <LaneRow key={lane.id} area={area} lane={lane} canPin={canPin} />);
}
