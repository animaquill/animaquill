import { getIn, objectKey, type ObjectRef } from "@animaquill/core";
import type { PropertySpec } from "@animaquill/schema";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ChangedField } from "../chat/ChangeDetailView.tsx";
import { trackOfClip } from "../mixer/track-clip.ts";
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
const keyOf = (clip: string, path: string) => changeKey(trackOfClip(clip) ?? clip, path);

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
export function AiGroupDot({
  clip,
  paths,
}: {
  readonly clip: string;
  readonly paths: readonly string[];
}) {
  const { t } = useTranslation();
  const any = useAi(
    ({ changes }) => changes.size > 0 && paths.some((path) => changes.has(keyOf(clip, path))),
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
 * Before the name of a property that AI changed last: a click says what it was and what it is, and
 * takes only this back. Nothing where AI did not change it.
 */
export function AiChangeDot({
  clip,
  spec,
  name,
  beside = false,
}: {
  readonly clip: string;
  readonly spec: PropertySpec;
  readonly name: string;
  /** In the margin of its row, so that the name stays where it is, in line with the others. */
  readonly beside?: boolean;
}) {
  const { t } = useTranslation();
  const change = useAi(({ changes }) => changes.get(keyOf(clip, spec.path)));
  const [anchor, setAnchor] = useState<DOMRect>();
  const { presence } = useWorkbench();
  if (!change) return null;
  const title = t("ai.presence.row", {
    who: whoOf(t, { worker: change.worker, label: presence.nameOf(change.worker) }),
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
          change={change}
          spec={spec}
          title={title}
          anchor={anchor}
          onClose={() => setAnchor(undefined)}
        />
      )}
    </>
  );
}

function ChangeBubble({
  change,
  spec,
  title,
  anchor,
  onClose,
}: {
  readonly change: AiChange;
  readonly spec: PropertySpec;
  readonly title: string;
  readonly anchor: DOMRect;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { store } = useSession();
  const workbench = useWorkbench();
  const [busy, setBusy] = useState(false);
  const { origin } = change;
  const { path } = spec;
  // As it was when it opened: whatever changes it after takes the dot away, and this with it.
  const { place, field, of, seen, blocked } = useMemo(() => {
    const at = change.path.slice(0, change.path.indexOf(path) + 1);
    const [, timeline = "", level, id = ""] = at;
    const sides = store?.beforeAfterOf(origin);
    return {
      place: at,
      seen: sides,
      of: { kind: level === "tracks" ? "track" : "clip", id, timeline } as const,
      field: sides && {
        path: `properties.${path}`,
        before: getIn(sides.before, at),
        after: getIn(sides.after, at),
      },
      blocked: workbench.partBlocked(origin, at),
    };
  }, [store, workbench, origin, change.path, path]);
  return (
    <Bubble anchor={anchor} title={title} onClose={onClose}>
      {field && seen && (
        <div className={styles.values}>
          <ChangedField field={field} spec={spec} change={of} seen={seen} />
        </div>
      )}
      <div className={styles.footer}>
        <Button
          disabled={busy || blocked !== undefined}
          onClick={() => {
            setBusy(true);
            void workbench.takeBackPlace(origin, place).then(onClose, onClose);
          }}
        >
          {t("ai.presence.undo")}
        </Button>
        {blocked && <span className={styles.blocked}>{t(`ai.presence.blocked.${blocked}`)}</span>}
      </div>
    </Bubble>
  );
}
