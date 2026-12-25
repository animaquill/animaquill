import type { MergeConflict } from "@animaquill/core";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../parts/Button.tsx";
import { Dialog } from "../parts/Dialog.tsx";
import {
  describeBoth,
  isTakeable,
  sideOf,
  takeSide,
  type BothChanged,
  type Which,
} from "../workbench/both-changed.ts";
import type { DialogRequest } from "../workbench/dialogs.ts";
import { useWorkbench } from "./context.ts";
import styles from "./BothChangedDialog.module.css";

type Request = Extract<DialogRequest, { kind: "bothChanged" }>;

const SIDES: readonly Which[] = ["ours", "theirs"];

/** One side of a place: what it has there, and a press puts it there. */
function Side({
  side,
  row,
  now,
  onTake,
}: {
  readonly side: Which;
  readonly row: BothChanged;
  readonly now: Which | undefined;
  readonly onTake: () => void;
}) {
  const { t } = useTranslation();
  const isUsed = side === now;
  return (
    <button
      type="button"
      className={styles.side}
      aria-pressed={isUsed}
      disabled={now === undefined}
      data-side={side}
      onClick={() => !isUsed && onTake()}
    >
      <span className={styles.whose}>{t(`folder.both.${side}`)}</span>
      {row.details.map((detail, index) => (
        <span key={index} className={row.isCode ? styles.code : styles.value}>
          {detail[side]}
        </span>
      ))}
    </button>
  );
}

/**
 * What people and something outside of the editor both changed: one place after another, with both
 * sides next to each other. The one that is there is marked, and pressing the other one puts it there
 * at once, back and forth. Each is a step to undo.
 */
export function BothChangedDialog({ request }: { readonly request: Request }) {
  const { dialogs, registrations } = useWorkbench();
  const { t } = useTranslation();
  const { title, store, conflicts, state } = request;
  useSyncExternalStore(store.subscribe, store.getState);
  // The names of what is in scenes come up when those have run.
  useSyncExternalStore(registrations.subscribe, registrations.getVersion);
  const dismiss = () => dialogs.answer(undefined);

  const rowOf = (conflict: MergeConflict, index: number) => {
    const row = describeBoth(t, state, conflict, registrations);
    const now = sideOf(store, conflict);
    const hasLabels = row.details.some(({ label }) => label !== undefined);
    return (
      <section key={index} className={styles.row} aria-label={row.name} data-both-changed="">
        <h3>
          {row.name}
          {now === undefined && <span className={styles.stale}>{t("folder.both.stale")}</span>}
        </h3>
        <div className={styles.sides} data-labels={hasLabels || undefined}>
          {hasLabels && (
            <div className={styles.labels}>
              {row.details.map(({ label }, at) => (
                <span key={at}>{label}</span>
              ))}
            </div>
          )}
          {SIDES.map((side) => (
            <Side
              key={side}
              side={side}
              row={row}
              now={now}
              onTake={() => void takeSide(store, conflict, side)}
            />
          ))}
        </div>
        {row.more > 0 && (
          <p className={styles.more}>{t("folder.both.more", { count: row.more })}</p>
        )}
      </section>
    );
  };

  return (
    <Dialog
      wide
      title={title}
      onDismiss={dismiss}
      buttons={
        <Button kind="primary" onClick={dismiss}>
          {t("folder.both.done")}
        </Button>
      }
    >
      <div className={styles.rows}>{conflicts.filter(isTakeable).map(rowOf)}</div>
    </Dialog>
  );
}
