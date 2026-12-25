import { type BeforeAfter, type Origin } from "@animaquill/core";
import type { PropertySpec } from "@animaquill/schema";
import { formatAddress } from "@animaquill/tools";
import { LocateFixed } from "lucide-react";
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { describeFailure } from "../export/words.ts";
import { formatNumber } from "../properties/scrub.ts";
import { formatTimecode, frameAt } from "../timeline/frames.ts";
import { changePicturesOf, type ShownPictures } from "./change-pictures.ts";
import type { ChangeRow } from "./change-rows.ts";
import { rateOf, unsetValue, valueWords, type About } from "./change-value.ts";
import {
  detailOf,
  hasKeys,
  keysChart,
  keysOf,
  mayOpen,
  valueOf,
  type ChangeDetail,
  type CodeDetail,
  type FieldDetail,
  type KeysChart as KeysPicture,
  type PictureAt,
} from "./change-detail.ts";
import { Compare } from "./Compare.tsx";
import { diffLines, hunksOf, type DiffHunk } from "./line-diff.ts";
import type { TurnChange } from "./summary.ts";
import styles from "./ChatPanel.module.css";

/** How many lines of code the card shows before “all”. */
const SHOWN_LINES = 40;
/** How many keys each side lists where there is a curve as well: the curve has the rest. */
const SHOWN_KEYS = 6;
/** The long side of the pictures before and after, in pixels. */
const PICTURE_SIDE = 480;

/** What a row shows when it opens, and the project before and after to show it from. */
export interface Detail {
  readonly detail: ChangeDetail;
  readonly seen: BeforeAfter;
  /** There is something its line does not say already: keys, code or a picture. */
  readonly hasMore: boolean;
}

/**
 * Works out what each row shows when it opens, by its key; nothing for one that has no more. From
 * the undo log of the task, or from the project before and after a change that has not happened yet
 * (`given`).
 */
export function useDetails(
  origin: Origin,
  rows: readonly ChangeRow[],
  given?: BeforeAfter,
): ReadonlyMap<string, Detail> {
  const workbench = useWorkbench();
  const { undo } = workbench;
  const { store } = useSession();
  // What it shows follows the project: the rest of it is as it is now. A few times a second is
  // enough while something is dragged.
  useSyncExternalStore(undo.subscribe, undo.getSnapshot);
  const shown = workbench.timeline.model?.id;
  const may = rows.some(({ change }) => mayOpen(change) !== "never");
  const seen = given ?? (may ? store?.beforeAfterOf(origin) : undefined);
  const isAsked = given !== undefined;
  return useMemo(() => {
    const found = new Map<string, Detail>();
    if (!seen) return found;
    for (const { key, change } of rows) {
      if (mayOpen(change) === "never") continue;
      const detail = detailOf(change, seen, shown, isAsked);
      if (!detail) continue;
      const hasMore =
        detail.code !== undefined ||
        detail.picture !== undefined ||
        detail.fields.some(hasKeys) ||
        // What is asked about has nothing else to see what it is made with.
        (change.change === "added" && detail.fields.length > 0);
      found.set(key, { detail, seen, hasMore });
    }
    return found;
  }, [rows, seen, shown, isAsked]);
}

/**
 * A row of the card of a task, opened, under its fields: the lines of code that changed, and the
 * picture before and after. From the undo log of the task on this device.
 */
export function ChangeDetailView({
  origin,
  change,
  detail,
  seen,
  isListed,
}: {
  readonly origin: Origin;
  readonly change: TurnChange;
  readonly detail: ChangeDetail;
  readonly seen: BeforeAfter;
  /** Its fields are listed above. Else the keys of the one it has go here. */
  readonly isListed: boolean;
}) {
  const [only] = detail.fields;
  const keys = isListed || !only || !hasKeys(only) ? undefined : only;
  if (!keys && !detail.code && !detail.picture) return null;
  return (
    <div className={styles.detail} data-testid="chat-change-detail">
      {keys && <KeysChart path={keys.path} name="" detail={detail} seen={seen} change={change} />}
      {detail.code && <CodeDiff origin={origin} code={detail.code} />}
      {detail.picture && (
        <Pictures origin={origin} change={change} at={detail.picture} seen={seen} />
      )}
    </div>
  );
}

/**
 * Keys before and after: numbers as two curves over the clock of the clip, the one before grey and
 * dashed; anything else as its keys, before against after. Nothing for a field without keys.
 */
export function KeysChart({
  path,
  name,
  detail,
  seen,
  change,
}: {
  readonly path: string;
  readonly name: string;
  readonly detail: ChangeDetail;
  readonly seen: BeforeAfter;
  readonly change: TurnChange;
}) {
  const { describe } = useWorkbench().keyframes;
  const field = detail.fields.find((each) => each.path === path);
  if (!field || !hasKeys(field)) return null;
  const abouts = {
    before: { change, state: seen.before, describe },
    after: { change, state: seen.after, describe },
  };
  const chart = keysChart(field, detail.clock, abouts);
  const lists = (
    <div className={styles.keyLists}>
      <KeyList path={path} value={field.before} about={abouts.before} />
      <span className={styles.arrow} aria-hidden="true">
        →
      </span>
      <KeyList path={path} value={field.after} about={abouts.after} />
    </div>
  );
  if (!chart) return <div className={styles.keys}>{lists}</div>;
  return (
    <div className={styles.keys}>
      <KeysCurves chart={chart} name={name} />
    </div>
  );
}

/** The curves of keys. Without a name, they only repeat what is said next to them. */
function KeysCurves({ chart, name }: { readonly chart: KeysPicture; readonly name: string }) {
  return (
    <svg
      className={styles.chart}
      viewBox={`0 0 ${chart.width} ${chart.height}`}
      preserveAspectRatio="none"
      {...(name === "" ? { "aria-hidden": true } : { role: "img", "aria-label": name })}
    >
      {chart.lines.map((line, index) => (
        <polyline
          key={index}
          points={line.points}
          className={line.side === "before" ? styles.curveBefore : styles.curveAfter}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {chart.dots.map((dot, index) => (
        <circle
          key={index}
          cx={dot.x}
          cy={dot.y}
          r={2.5}
          className={dot.side === "before" ? styles.dotBefore : styles.dotAfter}
        />
      ))}
    </svg>
  );
}

function KeyList({
  path,
  value,
  about,
  spec,
  most = Number.POSITIVE_INFINITY,
}: {
  readonly path: string;
  readonly value: unknown;
  readonly about: About;
  readonly spec?: PropertySpec;
  /** With more keys than this, the first of them and how many more there are. */
  readonly most?: number;
}) {
  const { t } = useTranslation();
  const keys = keysOf(valueOf(path, value, about));
  if (keys.length === 0) return <span className={styles.valueNone}>—</span>;
  const rate = rateOf(about.state);
  return (
    <ul className={styles.keyList}>
      {keys.slice(0, most).map((key, index) => (
        <li key={index}>
          {key.time !== undefined && (
            <span className={styles.keyTime}>{formatTimecode(frameAt(key.time, rate), rate)}</span>
          )}
          <OneValue path={path} value={key.value} about={about} {...(spec && { spec })} />
        </li>
      ))}
      {keys.length > most && (
        <li className={styles.keyTime}>
          {t("ai.presence.moreKeys", { count: keys.length - most })}
        </li>
      )}
    </ul>
  );
}

/** A value of a field. With what its property is, numbers are as its row in the properties has them. */
function OneValue({
  path,
  value,
  about,
  spec,
}: {
  readonly path: string;
  readonly value: unknown;
  readonly about: About;
  readonly spec?: PropertySpec;
}) {
  const { t } = useTranslation();
  // Never set, it is as its kind has it by itself.
  const given = value ?? (spec && unsetValue(spec.path, about, spec));
  const words =
    spec && typeof given === "number"
      ? { text: formatNumber(given, spec), color: undefined }
      : valueWords(t, path, given, about);
  if (!words) return <span className={styles.valueNone}>—</span>;
  return (
    <span className={styles.value} title={words.text}>
      {words.color !== undefined && (
        <span className={styles.swatch} style={{ background: words.color }} aria-hidden="true" />
      )}
      {words.text}
    </span>
  );
}

/**
 * One property before and after on its own, without its name: keys as curves with their times and
 * values under them, all else as values.
 */
export function ChangedField({
  field,
  spec,
  change,
  seen,
}: {
  readonly field: FieldDetail;
  readonly spec: PropertySpec;
  readonly change: About["change"];
  readonly seen: BeforeAfter;
}) {
  const { t } = useTranslation();
  const { describe } = useWorkbench().keyframes;
  const { path } = field;
  const abouts = {
    before: { change, state: seen.before, describe },
    after: { change, state: seen.after, describe },
  };
  const sides = (["before", "after"] as const).map((side) => ({
    side,
    value: field[side],
    about: abouts[side],
  }));
  if (!hasKeys(field)) {
    return (
      <span className={styles.fieldValues}>
        {sides.map(({ side, value, about }) => (
          <Fragment key={side}>
            {side === "after" && (
              <span className={styles.arrow} aria-hidden="true">
                →
              </span>
            )}
            <OneValue path={path} value={value} about={about} spec={spec} />
          </Fragment>
        ))}
      </span>
    );
  }
  const chart = keysChart(field, undefined, abouts);
  return (
    <div className={styles.keys}>
      {chart && <KeysCurves chart={chart} name="" />}
      <div className={styles.keySides}>
        {sides.map(({ side, value, about }) => (
          <div key={side} className={styles.keySide} data-side={side}>
            <span className={styles.keySideName}>
              {chart && (
                <svg width={16} height={4} aria-hidden="true">
                  <line
                    x1={0}
                    x2={16}
                    y1={2}
                    y2={2}
                    className={side === "before" ? styles.curveBefore : styles.curveAfter}
                  />
                </svg>
              )}
              {t(`ai.presence.${side}`)}
            </span>
            {keysOf(value).some(({ time }) => time !== undefined) ? (
              <KeyList
                path={path}
                value={value}
                about={about}
                spec={spec}
                {...(chart && { most: SHOWN_KEYS })}
              />
            ) : (
              <OneValue path={path} value={value} about={about} spec={spec} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The lines that changed, two around each; all of them in the code editor, side by side. */
function CodeDiff({ origin, code }: { origin: Origin; code: CodeDetail }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const { path, before = "", after = "", large } = code;
  const hunks = useMemo(
    () => (large ? [] : hunksOf(diffLines(before, after))),
    [large, before, after],
  );
  const total = hunks.reduce((sum, hunk) => sum + hunk.length, 0);
  // Up to `SHOWN_LINES` of them, cut where that is reached.
  const shown = all
    ? hunks
    : hunks.reduce<{ hunks: DiffHunk[]; left: number }>(
        (kept, hunk) => {
          if (kept.left <= 0) return kept;
          const part = hunk.slice(0, kept.left);
          return { hunks: [...kept.hunks, part], left: kept.left - part.length };
        },
        { hunks: [], left: SHOWN_LINES },
      ).hunks;
  return (
    <div className={styles.code}>
      {shown.length > 0 && (
        <div className={styles.codeLines} data-testid="chat-change-code">
          {shown.map((hunk, index) => (
            <Fragment key={index}>
              {index > 0 && (
                <div className={styles.hunkGap} aria-hidden="true">
                  ⋯
                </div>
              )}
              {hunk.map((line, at) => (
                <div key={at} className={styles.codeLine} data-kind={line.kind}>
                  <span className={styles.lineNumber}>{line.after ?? line.before}</span>
                  <span className={styles.lineText}>{line.text}</span>
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      )}
      <div className={styles.codeActions}>
        {total > SHOWN_LINES && !all && (
          <button type="button" className={styles.link} onClick={() => setAll(true)}>
            {t("chat.beforeAfter.all")}
          </button>
        )}
        <button
          type="button"
          className={styles.link}
          onClick={() => workbench.compareCode(`compare:${origin}:${path}`, path, before, after)}
        >
          {t("chat.beforeAfter.openCompare")}
        </button>
      </div>
    </div>
  );
}

/**
 * The picture before and after at one moment, rendered when the line opens, as it was then: the
 * project changing afterwards does not render them again until the line opens again. The time under
 * them goes to that moment on the timeline.
 */
function Pictures({
  origin,
  change,
  at,
  seen,
}: {
  origin: Origin;
  change: TurnChange;
  at: PictureAt;
  seen: BeforeAfter;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const [key] = useState(
    () => `${origin}\n${change.key}\n${at.timeline}\n${at.seconds}\n${store?.revisionId ?? ""}`,
  );
  const [request] = useState(() => ({ ...seen, ...at, side: PICTURE_SIDE }));
  const [shown, setShown] = useState<ShownPictures>();
  useEffect(() => {
    let live = true;
    void changePicturesOf(workbench.looks)
      .get(key, () => request)
      .then((pictures) => {
        if (live) setShown(pictures);
      });
    return () => {
      live = false;
    };
  }, [workbench, key, request]);
  const go = () =>
    workbench.goToRef(
      formatAddress({
        kind: "time",
        timeline: at.timeline,
        t: String(Math.round(at.seconds * 1000) / 1000),
      }),
    );
  const rate = rateOf(state);
  const time = formatTimecode(frameAt(at.seconds, rate), rate);
  return (
    <div className={styles.baPictures}>
      <Compare
        pictures={shown}
        format={state?.manifest.formats[0]}
        why={(side) => {
          const picture = shown?.[side];
          return picture && !picture.ok && state
            ? describeFailure(t, picture.failure, state, workbench.timeline)
            : undefined;
        }}
      />
      <button
        type="button"
        className={styles.baTime}
        aria-label={t("chat.beforeAfter.goTo", { time })}
        title={t("chat.beforeAfter.goTo", { time })}
        onClick={go}
      >
        <LocateFixed size={12} aria-hidden="true" />
        {time}
      </button>
    </div>
  );
}
