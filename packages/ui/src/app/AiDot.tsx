import { getIn, objectKey, type ObjectRef } from "@animaquill/core";
import type { PropertySpec } from "@animaquill/schema";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ChangedField } from "../chat/ChangeDetailView.tsx";
import { trackOfClip } from "../mixer/track-clip.ts";
import type { Cell } from "../properties/lines.ts";
import { nameOf } from "../properties/names.ts";
import { changeKey, type AiChange, type AiPresenceSnapshot } from "../workbench/ai-presence.ts";
import { aiText, whoOf } from "../workbench/ai-words.ts";
import styles from "./AiDot.module.css";
import { Bubble } from "../parts/Bubble.tsx";
import { Button } from "../parts/Button.tsx";
import { useSession, useWorkbench } from "./context.ts";
import { Tip } from "../parts/Tip.tsx";

/** What a list or a row shows of where AI is; it renders again only when that is another one. */
function useAi<T>(read: (snapshot: AiPresenceSnapshot) => T): T {
  const { presence } = useWorkbench();
  return useSyncExternalStore(presence.subscribe, () => read(presence.getSnapshot()));
}

/** How a property of a clip, or of the track or master that stands in for one, is told apart. */
const keyOf = ({ clip, spec }: Cell) => changeKey(trackOfClip(clip) ?? clip, spec.path);

/** A property that AI changed last, and what it did. */
interface Changed {
  readonly change: AiChange;
  readonly spec: PropertySpec;
}

const NONE: readonly Changed[] = [];

/** What AI changed last of some properties; of several clips, of the first that has any. */
function changedOf(cells: readonly Cell[], { changes }: AiPresenceSnapshot): readonly Changed[] {
  const all = cells.flatMap((cell) => {
    const change = changes.get(keyOf(cell));
    return change ? [{ change, spec: cell.spec, clip: cell.clip }] : [];
  });
  return all.filter(({ clip }) => clip === all[0]?.clip);
}

/** The same, and the same list again for as long as it is about the same changes. */
function useChanged(cells: readonly Cell[]): readonly Changed[] {
  const last = useRef(NONE);
  return useAi((snapshot) => {
    if (snapshot.changes.size === 0) return NONE;
    const now = changedOf(cells, snapshot);
    const was = last.current;
    const same =
      was.length === now.length &&
      now.every(({ change, spec }, at) => was[at]?.change === change && was[at].spec === spec);
    if (!same) last.current = now;
    return last.current;
  });
}

/**
 * A dot next to something in a list that AI is at or changed last: a ring while it only looks at it,
 * breathing while it changes it, steady after. `within` is a closed folder, for all that is in it.
 */
export function AiObjectDot({
  of,
  inText = false,
}: {
  readonly of: Pick<ObjectRef, "kind" | "id"> | { readonly within: string };
  /** Before a name that is not in a row of its own, which keeps no room between the two. */
  readonly inText?: boolean;
}) {
  const { t } = useTranslation();
  const mark = useAi(({ marks }) => {
    if (marks.size === 0) return undefined;
    if (!("within" in of)) return marks.get(objectKey(of));
    for (const each of marks.values()) {
      if (each.ref.kind === "file" && each.ref.id.startsWith(`${of.within}/`)) return each;
    }
    return undefined;
  });
  if (!mark) return null;
  const text = aiText(t, mark);
  return (
    <span
      className={inText ? `${styles.dot} ${styles.inText}` : styles.dot}
      data-ai={mark.doing ?? "changed"}
      role="img"
      aria-label={text}
      title={text}
    />
  );
}

/** On the title of a group that is folded up: AI changed something in it. */
export function AiGroupDot({ cells }: { readonly cells: readonly Cell[] }) {
  const { t } = useTranslation();
  const any = useAi(
    ({ changes }) => changes.size > 0 && cells.some((cell) => changes.has(keyOf(cell))),
  );
  if (!any) return null;
  return (
    <span
      className={styles.dot}
      data-ai="changed"
      role="img"
      aria-label={t("ai.presence.inside")}
    />
  );
}

/**
 * Before the name of a row of properties that AI changed last: a click says what it was and what it is, and
 * takes only this back; of a row with two numbers, each that it changed. Nothing where AI did not change it.
 */
export function AiChangeDot({
  cells,
  name,
  beside = false,
}: {
  readonly cells: readonly Cell[];
  readonly name: string;
  /** In the margin of its row, so that the name stays where it is, in line with the others. */
  readonly beside?: boolean;
}) {
  const { t } = useTranslation();
  const changed = useChanged(cells);
  const [anchor, setAnchor] = useState<DOMRect>();
  const { presence } = useWorkbench();
  const [first] = changed;
  if (!first) return null;
  const { worker } = first.change;
  const title = t("ai.presence.row", {
    who: whoOf(t, { worker, label: presence.nameOf(worker) }),
    name,
    interpolation: { escapeValue: false },
  });
  return (
    <>
      <Tip name={title} usage="">
        <button
          type="button"
          className={beside ? `${styles.button} ${styles.beside}` : styles.button}
          aria-label={title}
          aria-haspopup="dialog"
          aria-expanded={anchor !== undefined}
          onClick={(event) => {
            event.stopPropagation();
            setAnchor(event.currentTarget.getBoundingClientRect());
          }}
        >
          <span className={styles.dot} data-ai="changed" />
        </button>
      </Tip>
      {anchor && (
        <ChangeBubble
          changed={changed}
          title={title}
          anchor={anchor}
          onClose={() => setAnchor(undefined)}
        />
      )}
    </>
  );
}

function ChangeBubble({
  changed,
  title,
  anchor,
  onClose,
}: {
  readonly changed: readonly Changed[];
  readonly title: string;
  readonly anchor: DOMRect;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { store } = useSession();
  const workbench = useWorkbench();
  const [busy, setBusy] = useState(false);
  // As it was when it opened: whatever changes it after takes the dot away, and this with it.
  const places = useMemo(
    () =>
      changed.map(({ change: { origin, path: whole }, spec }) => {
        const at = whole.slice(0, whole.indexOf(spec.path) + 1);
        const [, timeline = "", level, id = ""] = at;
        const seen = store?.beforeAfterOf(origin);
        return {
          origin,
          at,
          spec,
          of: { kind: level === "tracks" ? "track" : "clip", id, timeline } as const,
          shown: seen && {
            seen,
            field: {
              path: `properties.${spec.path}`,
              before: getIn(seen.before, at),
              after: getIn(seen.after, at),
            },
          },
          blocked: workbench.partBlocked(origin, at),
        };
      }),
    [store, workbench, changed],
  );
  // What cannot go back any more is no reason to keep the rest.
  const blocked = places.every((place) => place.blocked !== undefined)
    ? places[0]?.blocked
    : undefined;
  const takeBack = async () => {
    for (const { origin, at } of places) await workbench.takeBackPlace(origin, at);
  };
  return (
    <Bubble anchor={anchor} title={title} onClose={onClose}>
      {places.map(
        ({ at, spec, of, shown }) =>
          shown && (
            <div key={at.join("/")} className={styles.values}>
              {places.length > 1 && <span className={styles.part}>{nameOf(t, spec)}</span>}
              <ChangedField field={shown.field} spec={spec} change={of} seen={shown.seen} />
            </div>
          ),
      )}
      <div className={styles.footer}>
        <Button
          disabled={busy || blocked !== undefined}
          onClick={() => {
            setBusy(true);
            void takeBack().then(onClose, onClose);
          }}
        >
          {t("ai.presence.undo")}
        </Button>
        {blocked && <span className={styles.blocked}>{t(`ai.presence.blocked.${blocked}`)}</span>}
      </div>
    </Bubble>
  );
}
