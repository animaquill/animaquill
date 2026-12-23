import type { TextStyleName } from "@animaquill/core";
import { Type } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { Button } from "../parts/Button.tsx";
import { hasTarget, styleOf, textTarget } from "./actions.ts";
import { StyleGrid, useStyleWords } from "./StyleGrid.tsx";
import { STYLE_GROUPS } from "./style-grid.ts";
import styles from "./TextPanel.module.css";

/**
 * Texts to put on the picture. With nothing selected a click on a style adds one at the playhead, to
 * type in right away; with texts selected it gives them that look, which a brush on the tiles says.
 * A drag always adds one, wherever it goes.
 */
export function TextPanel() {
  const workbench = useWorkbench();
  const { timeline, text } = workbench;
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const wordsOf = useStyleWords();
  const { model, selection, track, captionScope } = useSyncExternalStore(
    timeline.subscribe,
    timeline.getSnapshot,
  );
  const target = useMemo(
    () => textTarget(model, selection, track, captionScope),
    [model, selection, track, captionScope],
  );
  // The styles of captions are for the captions of the timeline, also while nothing is selected.
  const ofCaptions = useMemo(() => {
    if (hasTarget(target)) return target;
    const row = model?.rows.find(({ track: { kind, locked }, gone }) => {
      return kind === "caption" && !locked && !gone;
    });
    return row ? { ...target, tracks: [row.id] } : target;
  }, [model, target]);
  const [current, currentOfCaptions] = useMemo(
    () => [target, ofCaptions].map((one) => state && model && styleOf(state, model.id, one)),
    [state, model, target, ofCaptions],
  );
  const add = (style: TextStyleName) => void text.add(wordsOf(style), style);

  return (
    <div className={styles.panel}>
      <div className={styles.top}>
        <Button
          size="large"
          icon={<Type size={16} />}
          onClick={() => workbench.typeNewText("title")}
          disabled={!model}
        >
          {t("text.add")}
        </Button>
      </div>
      <div className={styles.list} data-scroll>
        {STYLE_GROUPS.map(({ id, styles: items }) => {
          const captions = id === "captions";
          const about = captions ? ofCaptions : target;
          const restyles = hasTarget(about);
          return (
            <section key={id} className={styles.group} aria-label={t(`text.groups.${id}`)}>
              <h3 className={styles.heading}>{t(`text.groups.${id}`)}</h3>
              {captions && (
                <div className={styles.making}>
                  <Button size="small" disabled={!model} onClick={() => workbench.writeCaption()}>
                    {t("text.captions.add")}
                  </Button>
                  <Button
                    size="small"
                    disabled={!model}
                    onClick={() => void workbench.pickSubtitles()}
                  >
                    {t("text.captions.import")}
                  </Button>
                  <Button
                    size="small"
                    disabled={!model}
                    onClick={() => {
                      workbench.openCaptions();
                      workbench.captionFiles.paste("");
                    }}
                  >
                    {t("text.captions.script")}
                  </Button>
                </div>
              )}
              <StyleGrid
                label={t(`text.groups.${id}`)}
                items={items}
                current={captions ? currentOfCaptions : current}
                draggable
                disabled={!model}
                onChoose={(style) => {
                  if (restyles) void text.restyle(style, about);
                  else if (captions) void text.addCaption(wordsOf(style), { style });
                  else add(style);
                }}
                onAdd={restyles && !captions ? add : undefined}
                brush={restyles}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
