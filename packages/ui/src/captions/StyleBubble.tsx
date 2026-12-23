import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useWorkbench, useSession } from "../app/context.ts";
import { Bubble } from "../parts/Bubble.tsx";
import { Button } from "../parts/Button.tsx";
import { styleOf, type TextTarget } from "../text/actions.ts";
import { STYLE_GROUPS } from "../text/style-grid.ts";
import { StyleGrid } from "../text/StyleGrid.tsx";
import styles from "./CaptionsPanel.module.css";

const STYLES = STYLE_GROUPS.find(({ id }) => id === "captions")?.styles ?? [];

/** Looks for all captions of the track, or for the selected ones. It stays, to try another. */
export function StyleBubble({
  anchor,
  scope,
  onClose,
}: {
  readonly anchor: DOMRect;
  readonly scope: "track" | "selected";
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { captions: editor, text, timeline } = useWorkbench();
  const { store } = useSession();
  const state = useProject(store);
  const { track, rows, selection, locked } = useSyncExternalStore(
    editor.subscribe,
    editor.getSnapshot,
  );
  const shown = timeline.model?.id;
  if (!state || track === undefined || shown === undefined) return null;
  const isTrack = scope === "track";
  const target: TextTarget = {
    clips: isTrack ? [] : rows.flatMap(({ id }) => (selection.has(id) ? [id] : [])),
    tracks: isTrack ? [track] : [],
    locked: false,
  };
  // These keep their own look while the track gets another.
  const apart = rows.filter(({ id, styled }) => styled && (isTrack || selection.has(id)));
  const title = isTrack
    ? t("captions.style.track")
    : t("captions.style.selected", { count: target.clips.length });
  return (
    <Bubble
      anchor={anchor}
      title={title}
      className={styles.looks}
      below={isTrack}
      onClose={onClose}
    >
      <StyleGrid
        label={title}
        items={STYLES}
        current={styleOf(state, shown, target)}
        disabled={locked}
        onChoose={(style) => {
          editor.commit();
          void text.restyle(style, target);
        }}
      />
      {apart.length > 0 && (
        <Button
          size="small"
          disabled={locked}
          onClick={() => void text.clearOwnLook(apart.map((row) => row.id))}
        >
          {isTrack ? t("captions.style.apart", { count: apart.length }) : t("text.scope.follow")}
        </Button>
      )}
    </Bubble>
  );
}
