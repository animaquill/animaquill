import { formatAddress, type UntoldChange } from "@animaquill/tools";
import { PencilLine, Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../../app/context.ts";
import { FieldLabel } from "../FieldLabel.tsx";
import { useShownChat } from "../shown.ts";
import { yoursRow } from "../yours.ts";
import styles from "./input.module.css";

/** How many objects the list names: as many as the message does. */
const LISTED = 10;
/** How many fields of one object it shows. */
const FIELDS = 4;
const GAP = 6;
const MARGIN = 8;

/**
 * "你改的 3 处", beside "带上": what people changed since AI last looked goes with their message, so
 * that AI goes on from it. Pointed at, or with the keyboard on it, it lists what they are, each from
 * what to what, and they light up on the timeline. Its × leaves the values out of the next message:
 * AI still hears which ones, or it would write over them. Nothing where nothing changed, and while
 * a task runs, as its tools tell AI then.
 */
export function SinceTag() {
  const { since, sinceBare, running } = useShownChat();
  return running || since.length === 0 ? null : <Tag since={since} bare={sinceBare} />;
}

function Tag({ since, bare }: { readonly since: readonly UntoldChange[]; readonly bare: boolean }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const tag = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const count = new Set(since.map(({ kind, id, timeline }) => `${kind}\n${timeline}\n${id}`)).size;
  const show = (on: boolean) => {
    if (on === open) return;
    setOpen(on);
    const timeline = workbench.timeline.model?.id;
    const clips = since
      .filter((each) => each.kind === "clip" && each.timeline === timeline && !each.removed)
      .map(({ id }) => id);
    workbench.pointAt(
      on && clips.length > 0 && timeline !== undefined
        ? formatAddress({ kind: "objects", ids: [...new Set(clips)], timeline })
        : undefined,
    );
  };
  // Gone while it was pointed at, as when the message went: nothing stays lit up.
  const lit = useRef(false);
  useEffect(() => {
    lit.current = open;
  }, [open]);
  useEffect(
    () => () => {
      if (lit.current) workbench.pointAt(undefined);
    },
    [workbench],
  );
  const name = t("chat.compose.since", { count });
  const label = bare ? t("chat.compose.sinceBare", { count }) : name;
  const toggle = t(bare ? "chat.compose.sinceValues" : "chat.compose.sinceNoValues");
  // A click on the tag leaves the words where they were being written.
  const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();
  return (
    <div
      ref={tag}
      className={styles.carry}
      role="group"
      aria-label={label}
      data-testid="chat-since"
      data-off={bare ? "" : undefined}
      onPointerEnter={(event) => event.pointerType !== "touch" && show(true)}
      onPointerLeave={(event) => event.pointerType !== "touch" && show(false)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) show(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        show(false);
      }}
    >
      <button
        type="button"
        className={styles.sinceName}
        aria-expanded={open}
        aria-label={label}
        data-testid="chat-since-name"
        onPointerDown={keepFocus}
        onFocus={(event) => event.currentTarget.matches(":focus-visible") && show(true)}
        onClick={() => show(true)}
      >
        <PencilLine size={12} aria-hidden className={styles.carryIcon} />
        <span className={`${styles.carryName} ${styles.wideOnly}`}>{label}</span>
        <span className={`${styles.carryName} ${styles.narrowOnly}`}>
          {t("chat.compose.sinceShort", { count })}
        </span>
      </button>
      <button
        type="button"
        className={styles.carryToggle}
        aria-label={toggle}
        title={toggle}
        data-testid="chat-since-values"
        onPointerDown={keepFocus}
        onClick={() => workbench.chat.setSinceBare(!bare)}
      >
        {bare ? <Plus size={11} aria-hidden /> : <X size={11} aria-hidden />}
      </button>
      {open && <List since={since} bare={bare} anchor={tag} />}
    </div>
  );
}

/** What people changed, a row for each object, over the tag: its fields from what to what. */
function List(props: {
  readonly since: readonly UntoldChange[];
  readonly bare: boolean;
  readonly anchor: RefObject<HTMLElement | null>;
}) {
  const { since, bare, anchor } = props;
  const { t } = useTranslation();
  const { keyframes } = useWorkbench();
  const { store } = useSession();
  const state = useProject(store);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    const at = anchor.current?.getBoundingClientRect();
    if (!element || !at) return;
    const { width, height } = element.getBoundingClientRect();
    const left = Math.min(Math.max(at.left, MARGIN), innerWidth - width - MARGIN);
    const above = at.top - GAP - height;
    element.style.left = `${left}px`;
    element.style.top = `${above >= MARGIN ? above : at.bottom + GAP}px`;
  });
  const rows = since
    .slice(0, LISTED)
    .map((change) => yoursRow(t, change, state, keyframes.describe));
  const more = since.length - rows.length;
  return createPortal(
    <div ref={box} className={styles.sinceList} role="tooltip" data-testid="chat-since-list">
      {rows.map(({ key, object, did, fields }) => (
        <div key={key} className={styles.sinceRow}>
          <div className={styles.sinceObject}>
            {object}
            {did !== undefined && <span className={styles.sinceDid}>{did}</span>}
          </div>
          {fields.slice(0, FIELDS).map(({ name, of, before, after, between }) => (
            <div key={name} className={styles.sinceField}>
              <FieldLabel text={name} of={of} />
              {!bare && after !== undefined && (
                <span className={styles.sinceValue}>
                  {before !== undefined && `${before} → `}
                  <strong>{after}</strong>
                  {between !== undefined && <span className={styles.sinceBetween}>{between}</span>}
                </span>
              )}
            </div>
          ))}
          {fields.length > FIELDS && (
            <div className={styles.sinceField}>
              {t("chat.compose.sinceMore", { count: fields.length - FIELDS })}
            </div>
          )}
        </div>
      ))}
      {more > 0 && (
        <div className={styles.sinceField}>{t("chat.compose.sinceMore", { count: more })}</div>
      )}
    </div>,
    document.body,
  );
}
