import { useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { entryOf, sceneSourceOf } from "@animaquill/core";
import { sceneKey } from "@animaquill/render";
import { useSession, useWorkbench } from "../app/context.ts";
import { Tip } from "../app/Tip.tsx";
import { Notice } from "./Notice.tsx";
import { heldScenes } from "./opening-record.ts";
import styles from "./PreviewNotices.module.css";

/** Text from a project is text, whatever it looks like. */
const plain = { interpolation: { escapeValue: false } };

const nothing = () => () => {};

/**
 * The scenes that do not run because the page went down with them the last time, and the ways out:
 * to run them again, one by one or all at once, and to have AI look at their code. What gets other
 * code runs by itself, and is not in here any more.
 */
export function HeldScenes() {
  const workbench = useWorkbench();
  const { preview } = workbench;
  const { t } = useTranslation();
  const { store } = useSession();
  const { skip, trying } = useSyncExternalStore(preview.subscribe, preview.getSnapshot);
  const state = useSyncExternalStore(store?.subscribe ?? nothing, () => store?.getState());
  const scenes = useMemo(() => {
    if (!state || skip.length === 0) return [];
    return heldScenes(state, skip).map((id) => ({
      id,
      key: sceneKey(id, sceneSourceOf(state, id)?.revision ?? ""),
      name: entryOf(state.scenes, id)?.name || id,
    }));
  }, [state, skip]);

  if (trying) {
    const id = trying.scene.slice(0, trying.scene.lastIndexOf("@"));
    const name = entryOf(state?.scenes, id)?.name || id;
    const { index, count } = trying;
    return (
      <Notice>
        {count === 1
          ? t("preview.held.tryingOne", { name, ...plain })
          : t("preview.held.trying", { name, index, count, ...plain })}
      </Notice>
    );
  }
  const [first] = scenes;
  if (!first) return null;

  const openOneByOne = () =>
    void preview.openOneByOne(
      scenes.map(({ key }) => key),
      (key) => workbench.showScene(key),
    );
  const ask = (
    <button type="button" data-quiet="" onClick={() => workbench.askAboutScenes(scenes)}>
      {t("preview.held.askAi")}
    </button>
  );
  if (scenes.length === 1) {
    return (
      <Notice
        actions={
          <span className={styles.actions}>
            <button type="button" onClick={openOneByOne}>
              {t("preview.held.open")}
            </button>
            {ask}
          </span>
        }
      >
        {t("preview.held.one", { name: first.name, ...plain })}
      </Notice>
    );
  }
  const names = scenes.map(({ name }) => name).join("、");
  return (
    <Notice
      actions={
        <span className={styles.actions}>
          <Tip name={t("preview.held.oneByOne")} usage={t("preview.held.oneByOneHelp")}>
            <button type="button" onClick={openOneByOne}>
              {t("preview.held.oneByOne")}
            </button>
          </Tip>
          <button type="button" data-quiet="" onClick={() => preview.openAll()}>
            {t("preview.held.all")}
          </button>
          {ask}
        </span>
      }
    >
      <Tip name={t("preview.held.names", { names, ...plain })} usage="">
        <span>{t("preview.held.some", { count: scenes.length })}</span>
      </Tip>
    </Notice>
  );
}
