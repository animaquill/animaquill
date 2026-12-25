import {
  aiTask,
  entryOf,
  pathOfObject,
  type BeforeAfter,
  type Origin,
  type Path,
  type ProjectState,
} from "@animaquill/core";
import { ChevronRight, ExternalLink, LocateFixed, Redo2, Undo2 } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { IconButton } from "../parts/Button.tsx";
import { Tip } from "../parts/Tip.tsx";
import type { Workbench } from "../workbench/workbench.ts";
import {
  changeLine,
  fieldWords,
  newPlaceOf,
  rowWords,
  type FieldWords,
  type RowWords,
} from "./change-line.ts";
import { isBehind, refOf, type ChangeRow, type FieldRow, type Place } from "./change-rows.ts";
import { fieldName, thingOf, valueWords, type Describe, type ValueWords } from "./change-value.ts";
import { ChangeDetailView, KeysChart, useDetails, type Detail } from "./ChangeDetailView.tsx";
import { columnsOf, leastOf } from "./columns.ts";
import { FieldLabel } from "./FieldLabel.tsx";
import { changeName } from "./objectName.ts";
import styles from "./card.module.css";

/** What it shows of what changed before it opens up. */
const SHOWN_CHANGES = 6;
const SHOWN_SAID = 3;
/** How many of the rows that go along a bubble names. */
const SHOWN_ALONG = 2;

const quote = (name: string) => `「${name}」`;

/** Whether an object is still in the project, to go to it. */
function isThere(state: ProjectState | undefined, path: Path): boolean {
  let node: unknown = state;
  for (const key of path) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) return false;
    node = (node as Record<string, unknown>)[key];
  }
  return node !== undefined;
}

/** What a clip shows, for the color it has: from the project, or from before it went. */
function kindOfClip(
  { change }: ChangeRow,
  states: readonly (ProjectState | undefined)[],
): string | undefined {
  if (change.kind !== "clip") return undefined;
  for (const state of states) {
    const timeline = entryOf(state?.timelines, change.timeline ?? "");
    const clip = entryOf(timeline?.clips, change.id);
    if (clip) return clip.source.kind;
  }
  return undefined;
}

/**
 * What an AI task or a batch changed, a row for each thing (`rowsOf`): what it is, what of it, the
 * value before and the one after. A row with places in the undo log can go back on its own, and
 * come again; one that somebody changed since says so. It opens where there is more to see: all of
 * its fields, keys as curves, code, the picture before and after. `allOpen` opens every row at once
 * ("对比"), each of which can still be closed. A change that waits for people to allow it gives its
 * own before and after (`seen`), and has nothing to take back.
 */
export function ChangeRows({
  origin,
  rows,
  said = [],
  seen,
  allOpen = false,
}: {
  readonly origin: Origin;
  readonly rows: readonly ChangeRow[];
  readonly said?: readonly string[];
  readonly seen?: BeforeAfter;
  readonly allOpen?: boolean;
}) {
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const [open, setOpen] = useState(false);
  const details = useDetails(origin, rows, seen);
  const shown = open ? rows : rows.slice(0, SHOWN_CHANGES);
  const sentences = open ? said : said.slice(0, SHOWN_SAID);
  return (
    <div className={styles.changes} data-testid="chat-changes">
      {sentences.map((sentence, index) => (
        <p key={index} className={styles.said}>
          {sentence}
        </p>
      ))}
      {shown.map((row) => (
        <Row
          key={row.key}
          origin={origin}
          row={row}
          rows={rows}
          detail={details.get(row.key)}
          allOpen={allOpen}
          state={state}
          {...(seen && { seen })}
        />
      ))}
      {(rows.length > SHOWN_CHANGES || said.length > SHOWN_SAID) && (
        <button type="button" className={styles.more} onClick={() => setOpen(!open)}>
          {open
            ? t("chat.summary.less")
            : rows.length > SHOWN_CHANGES
              ? t("chat.summary.more", { count: rows.length - SHOWN_CHANGES })
              : t("chat.summary.saidMore", { count: said.length - SHOWN_SAID })}
        </button>
      )}
    </div>
  );
}

/** Whether a row opens to more than it says already. */
export const opens = (row: ChangeRow, words: RowWords, detail: Detail | undefined): boolean =>
  detail?.hasMore === true || (row.fields.length > 0 && words.fields.length < countShown(row));

/** The fields a row has to show, one of which it says in its own line. */
const countShown = ({ fields }: ChangeRow) => (fields.length > 1 ? fields.length : 0);

function Row({
  origin,
  row,
  rows,
  detail,
  allOpen,
  state,
  seen,
}: {
  readonly origin: Origin;
  readonly row: ChangeRow;
  readonly rows: readonly ChangeRow[];
  readonly detail: Detail | undefined;
  readonly allOpen: boolean;
  readonly state: ProjectState | undefined;
  readonly seen?: BeforeAfter;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  // Opened or closed by people; else as "对比" says, which takes back what they did when it changes.
  const [own, setOwn] = useState<{ readonly open: boolean; readonly under: boolean }>();
  const wanted = own !== undefined && own.under === allOpen ? own.open : allOpen;
  const { change, place } = row;
  const goesTo = seen && newPlaceOf(t, change, seen.after);
  const pending = seen !== undefined;
  const { describe } = workbench.keyframes;
  const words = rowWords(t, row, state, pending, describe);
  const canOpen = opens(row, words, detail);
  const open = canOpen && wanted;
  const sentence = changeLine(t, change, state, pending, row.pieces.length, describe);
  const stuck = stuckText(t, workbench, origin, place);
  const out = place?.state === "out";
  const goesOut = row.fields.filter((field) => field.place?.state === "out").length;
  const note =
    stuck ??
    (place?.state === "partly" && goesOut > 0 && words.fields.length === 0
      ? t("chat.card.partly", { count: goesOut })
      : undefined);
  const behind = row.fields.some(isBehind) ? t("chat.card.stepBack") : undefined;
  const name = [out ? t("chat.card.out", { line: sentence, ...asText }) : sentence, note ?? behind]
    .filter(Boolean)
    .join("，");
  const at = pathOfObject(refOf(change));
  const there = change.change !== "removed" && isThere(state, at);
  const opensCode = change.kind === "file" || change.kind === "scene";
  const goName = opensCode ? t("chat.summary.open") : t("chat.summary.locate");
  const along = row.along.flatMap((key) => {
    const other = rows.find((each) => each.key === key);
    const called = other && changeName(t, other.change, state);
    return called === undefined ? [] : [quote(called)];
  });
  const usage =
    along.length > 0
      ? t("chat.card.along", {
          list: `${along.slice(0, SHOWN_ALONG).join("")}${along.length > SHOWN_ALONG ? "…" : ""}`,
          ...asText,
        })
      : "";
  // Open, its fields are in lines of their own: the line of the row says only what it is.
  const listed =
    open && countShown(row) > 0 ? row.fields : words.fields.map(({ row: each }) => each);
  // What something new is made with, for people asked to allow it.
  const made = open && pending && change.change === "added" ? (detail?.detail.fields ?? []) : [];
  const head = (
    <>
      <span className={styles.label} data-testid="chat-change-name">
        <span className={styles.object}>{words.object}</span>
        {words.what !== "" && <FieldLabel text={words.what} of={words.of} />}
      </span>
      {note === undefined ? (
        <Values
          before={words.before}
          after={words.after}
          out={out}
          names={leastOf(words.object) + leastOf(words.what, words.of)}
        />
      ) : (
        <Note text={note} stuck={stuck === undefined ? undefined : place?.stuck} />
      )}
    </>
  );
  return (
    <div
      className={styles.row}
      data-testid="chat-change"
      data-clip={kindOfClip(row, [state, seen?.before, detail?.seen.before, detail?.seen.after])}
      data-state={place?.state}
    >
      <div className={styles.line} data-out={out || undefined}>
        {canOpen ? (
          <button
            type="button"
            className={styles.open}
            aria-expanded={open}
            aria-label={name}
            title={sentence}
            onClick={() => setOwn({ open: !open, under: allOpen })}
          >
            <ChevronRight size={12} className={styles.twisty} aria-hidden="true" />
            {head}
          </button>
        ) : (
          <span className={styles.still} title={sentence} aria-label={name} role="group">
            {head}
          </span>
        )}
        <span className={styles.acts} data-pending={pending || undefined}>
          {/* What is only asked about cannot be gone to yet. */}
          {change.change !== "removed" && change.kind !== "project" && (there || !pending) && (
            <IconButton
              size="small"
              className={`${styles.act} ${styles.go}`}
              label={there ? goName : t("chat.summary.gone")}
              aria-label={`${goName}：${words.object}`}
              aria-disabled={!there || undefined}
              data-testid="chat-change-go"
              onClick={() => {
                if (there) workbench.goToObject(refOf(change));
              }}
            >
              {opensCode ? (
                <ExternalLink size={12} aria-hidden />
              ) : (
                <LocateFixed size={13} aria-hidden />
              )}
            </IconButton>
          )}
          {!pending && (
            <TakeBack
              origin={origin}
              place={place}
              line={sentence}
              usage={usage}
              last={
                row.fields.length === 1 ? lastOf(t, row, row.fields[0], state, describe) : undefined
              }
            />
          )}
        </span>
      </div>
      {goesTo !== undefined && (
        <p className={styles.place} data-testid="chat-change-place">
          {goesTo}
        </p>
      )}
      {made.length > 0 && detail && (
        <div className={styles.fields}>
          {made.map(({ path, after }) => (
            <Made key={path} path={path} value={after} detail={detail} change={change} />
          ))}
        </div>
      )}
      {listed.length > 0 && (
        <div className={styles.fields}>
          {listed.map((field) => (
            <Field
              key={field.path}
              origin={origin}
              row={row}
              field={field}
              state={state}
              pending={pending}
              isOnly={row.place !== undefined && row.fields.length === 1}
            >
              {open && detail?.detail.fields.some(({ path }) => path === field.path) && (
                <KeysChart
                  path={field.path}
                  name={fieldNameOf(t, row, field, state, describe)}
                  detail={detail.detail}
                  seen={detail.seen}
                  change={change}
                />
              )}
            </Field>
          ))}
        </div>
      )}
      {open && detail && (
        <ChangeDetailView
          origin={origin}
          change={change}
          detail={detail.detail}
          seen={detail.seen}
          isListed={listed.length > 0 || made.length > 0}
        />
      )}
    </div>
  );
}

/** Text from a project is text, whatever it looks like. */
const asText = { interpolation: { escapeValue: false } } as const;

const fieldNameOf = (
  t: TFunction,
  { change }: ChangeRow,
  field: FieldRow,
  state: ProjectState | undefined,
  describe: Describe,
) => fieldWords(t, field, { change, state, describe }).name;

/** What the write of a field that went made of it, where an earlier one of the task is there. */
interface Last {
  /** In a few words: "改成 -200". */
  readonly value: string;
  /** The row as a sentence, once that comes again. */
  readonly line: string;
}

function lastOf(
  t: TFunction,
  { change }: ChangeRow,
  field: FieldRow | undefined,
  state: ProjectState | undefined,
  describe: Describe,
): Last | undefined {
  if (field?.last === undefined) return undefined;
  const again = { ...field, after: field.last };
  const { after } = fieldWords(t, again, { change, state, describe });
  return {
    value: after ? t("chat.card.stepAgain", { value: after.text, ...asText }) : "",
    line: changeLine(t, { ...change, fields: [again] }, state, false, 0, describe),
  };
}

/** One field of a row, with its own way back: the rest of what AI did to the object stays. */
function Field({
  origin,
  row,
  field,
  state,
  pending,
  isOnly,
  children,
}: {
  readonly origin: Origin;
  readonly row: ChangeRow;
  readonly field: FieldRow;
  readonly state: ProjectState | undefined;
  readonly pending: boolean;
  /** The row has no other: its own button takes this back already. */
  readonly isOnly: boolean;
  readonly children?: ReactNode;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { describe } = workbench.keyframes;
  const about = { change: row.change, state, describe };
  const words: FieldWords = fieldWords(t, field, about, pending);
  const line = changeLine(t, { ...row.change, fields: [field] }, state, pending, 0, describe);
  const out = field.place?.state === "out";
  const stuck = stuckText(t, workbench, origin, field.place);
  const behind = isBehind(field) ? t("chat.card.stepBack") : undefined;
  const said = [out ? t("chat.card.out", { line, ...asText }) : line, stuck ?? behind]
    .filter(Boolean)
    .join("，");
  return (
    <div className={styles.field} data-field={field.path} data-testid="chat-change-field">
      <div className={styles.line} data-out={out || undefined}>
        <span className={styles.still} role="group" aria-label={said} title={line}>
          <span className={styles.label}>
            <FieldLabel text={words.name} of={words.of} />
          </span>
          {stuck === undefined ? (
            <Values
              before={words.before}
              after={words.after ?? (words.what === undefined ? undefined : { text: words.what })}
              out={out}
              names={leastOf(words.name, words.of)}
            />
          ) : (
            <Note text={stuck} stuck={field.place?.stuck} />
          )}
        </span>
        <span className={styles.acts} data-pending={pending || undefined}>
          {!pending && !isOnly && (
            <TakeBack
              origin={origin}
              place={field.place}
              line={line}
              last={lastOf(t, row, field, state, describe)}
            />
          )}
        </span>
      </div>
      {children}
    </div>
  );
}

/** One thing a new object is made with, that people are asked to allow. */
function Made({
  path,
  value,
  detail: { detail, seen },
  change,
}: {
  readonly path: string;
  readonly value: unknown;
  readonly detail: Detail;
  readonly change: ChangeRow["change"];
}) {
  const { t } = useTranslation();
  const { describe } = useWorkbench().keyframes;
  const about = { change, state: seen.after, describe };
  const name = fieldName(t, path, about);
  const of = thingOf(path, about);
  return (
    <div className={styles.field} data-field={path} data-testid="chat-change-field">
      <div className={styles.line}>
        <span className={styles.still}>
          <span className={styles.label}>
            <FieldLabel text={name} of={of} />
          </span>
          <Values after={valueWords(t, path, value, about)} out={false} names={leastOf(name, of)} />
        </span>
      </div>
      <KeysChart path={path} name={name} detail={detail} seen={seen} change={change} />
    </div>
  );
}

/** A value of up to this has all of its room, however narrow the chat is: cut, it says another one. */
const MOST_COLUMNS = 8;
/** What shows a color. */
const SWATCH = 3;

/**
 * The value before, crossed out, and the one after; once taken back the other way round. Where both
 * do not fit, the one that is not in the project goes. What it says is in the name of the row.
 */
function Values({
  before,
  after,
  out,
  names,
}: {
  readonly before?: ValueWords | undefined;
  readonly after?: ValueWords | undefined;
  readonly out: boolean;
  /** How wide the names in front of it have to be, see `leastOf`. */
  readonly names: number;
}) {
  if (!before && !after) return null;
  const { text = "", color } = (out ? before : after) ?? {};
  const columns = columnsOf(text);
  const isColor = color !== undefined;
  const room = Math.min(columns, MOST_COLUMNS) + (isColor ? SWATCH : 0);
  const value = (words: ValueWords | undefined, isIn: boolean) =>
    words && (
      <span className={isIn ? styles.now : styles.gone}>
        {words.color !== undefined && (
          <span className={styles.swatch} style={{ background: words.color }} />
        )}
        <span className={styles.valueText}>{words.text}</span>
      </span>
    );
  return (
    <span
      className={styles.values}
      style={{ "--columns": room, "--names": names } as CSSProperties}
      // A color still shows, and what is longer gets cut anyway: they leave the names some room.
      data-gives={isColor || columns > MOST_COLUMNS || undefined}
      data-testid="chat-change-value"
      aria-hidden="true"
    >
      <span className={styles.pair} data-out={out || undefined}>
        {value(before, out)}
        {value(after, !out)}
      </span>
    </span>
  );
}

/** Why a row stays as it is, in place of values that are not in the project any more. */
function Note({ text, stuck }: { readonly text: string; readonly stuck: Place["stuck"] }) {
  const { t } = useTranslation();
  const note = (
    <span className={styles.note} data-testid="chat-change-note">
      {text}
    </span>
  );
  return stuck ? (
    <Tip name={text} usage={t(`chat.card.stuckUsage.${stuck}`)}>
      {note}
    </Tip>
  ) : (
    note
  );
}

/** Who changed a place since, in a few words, where that keeps it from going back. */
function stuckText(
  t: TFunction,
  workbench: Workbench,
  origin: Origin,
  place: Place | undefined,
): string | undefined {
  if (!place?.stuck) return undefined;
  if (place.stuck === "inUse") return t("chat.card.stuck.inUse");
  const by = workbench.keptByOf(origin, place.paths);
  if (by?.kind === "others") return t("chat.card.stuck.others");
  if (by?.kind !== "chat") return t("chat.card.stuck.you");
  const { chat } = workbench;
  const own = chat.chatOfTask(origin.slice(aiTask("").length));
  return own && (own.title || t("chat.untitled")) === by.title
    ? t("chat.card.stuck.ai")
    : t("chat.card.stuck.chat", { title: by.title, ...asText });
}

/**
 * Takes back a row or a field of it, or does it again: the same button, which keeps the focus. Where
 * some of it went and some did not, there is a second one, always in sight, that brings that again.
 */
function TakeBack({
  origin,
  place,
  line,
  usage = "",
  last,
}: {
  readonly origin: Origin;
  readonly place: Place | undefined;
  readonly line: string;
  readonly usage?: string;
  /** What bringing again what went comes to. */
  readonly last?: Last | undefined;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const main = useRef<HTMLButtonElement>(null);
  const can = place?.can;
  if (!place || !can) return null;
  const go = (direction: "undo" | "redo") =>
    void workbench.takeBackPart(origin, place.paths, direction);
  const nameOf = (direction: "undo" | "redo", said: string, more: string) => ({
    label: t(direction === "redo" ? "chat.card.redoRow" : "chat.card.undoRow"),
    usage: more,
    "aria-label": t(direction === "redo" ? "chat.card.redoRowOf" : "chat.card.undoRowOf", {
      line: said,
      ...asText,
    }),
    "data-testid": direction === "redo" ? "chat-change-redo" : "chat-change-undo",
  });
  return (
    <>
      {place.again && (
        <IconButton
          {...nameOf("redo", last?.line ?? line, last?.value ?? "")}
          size="small"
          className={`${styles.act} ${styles.again}`}
          onClick={() => {
            // This one goes with what it does.
            main.current?.focus({ preventScroll: true });
            go("redo");
          }}
        >
          <Redo2 size={13} aria-hidden />
        </IconButton>
      )}
      <IconButton
        {...nameOf(can, usage === "" ? line : `${line}，${usage}`, usage)}
        ref={main}
        size="small"
        className={`${styles.act} ${styles.back}`}
        onClick={() => go(can)}
      >
        {can === "redo" ? <Redo2 size={13} aria-hidden /> : <Undo2 size={13} aria-hidden />}
      </IconButton>
    </>
  );
}
