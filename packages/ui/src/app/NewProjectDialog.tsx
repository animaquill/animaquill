import { NEW_FRAME_RATES } from "@animaquill/schema";
import { FolderOpen } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { DialogRequest } from "../workbench/dialogs.ts";
import type { NewProjectDraft } from "../workbench/new-project.ts";
import type { ProjectFolders } from "../workbench/project-folders.ts";
import { Segmented } from "../parts/Segmented.tsx";
import { useWorkbench } from "./context.ts";
import host from "./DialogHost.module.css";
import styles from "./NewProjectDialog.module.css";

type NewProjectRequest = Extract<DialogRequest, { kind: "newProject" }>;

/** "新建项目": what it is called, its format, and where its folder goes. */
export function NewProjectDialog({ request }: { request: NewProjectRequest }) {
  const { dialogs, projectFolders } = useWorkbench();
  const { t } = useTranslation();
  const { draft } = request;
  const { name, shape, width, height, fps } = useSyncExternalStore(
    draft.subscribe,
    draft.getSnapshot,
  );
  const making = useSyncExternalStore(draft.subscribe, draft.isMaking);
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    nameInput.current?.focus();
    nameInput.current?.select();
    return () => element?.close();
  }, []);

  // Not while it is being made: it would come up after people thought better of it.
  const dismiss = () => {
    if (!making) dialogs.answer(undefined);
  };
  const invalid = draft.format === undefined;

  return (
    <dialog
      ref={dialog}
      className={`${host.wide} ${styles.dialog}`}
      aria-label={t("newProject.title")}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <form
        className={host.content}
        onSubmit={(event) => {
          event.preventDefault();
          // Right in the press: the browser asks for a folder only then.
          void draft.submit();
        }}
      >
        <h2>{t("newProject.title")}</h2>

        <label className={styles.name}>
          <span>{t("project.nameLabel")}</span>
          <input
            ref={nameInput}
            aria-label={t("project.nameLabel")}
            spellCheck={false}
            autoComplete="off"
            value={name}
            onChange={(event) => draft.setName(event.target.value)}
          />
        </label>

        {projectFolders && <Place folders={projectFolders} draft={draft} />}

        <div className={styles.format}>
          <label>
            <span>{t("newProject.format.label")}</span>
            <select
              value={shape}
              onChange={(event) => draft.setShape(event.target.value as typeof shape)}
            >
              {(["landscape", "portrait", "square", "custom"] as const).map((each) => (
                <option key={each} value={each}>
                  {t(`newProject.format.shape.${each}`)}
                </option>
              ))}
            </select>
          </label>
          {shape === "custom" && (
            <>
              <label>
                <span>{t("newProject.format.width")}</span>
                <input
                  className={styles.size}
                  inputMode="numeric"
                  aria-invalid={invalid}
                  value={width}
                  onChange={(event) => draft.setSize(event.target.value, height)}
                />
              </label>
              <label>
                <span>{t("newProject.format.height")}</span>
                <input
                  className={styles.size}
                  inputMode="numeric"
                  aria-invalid={invalid}
                  value={height}
                  onChange={(event) => draft.setSize(width, event.target.value)}
                />
              </label>
            </>
          )}
          <label>
            <span>{t("newProject.format.fps")}</span>
            <select
              value={fps}
              onChange={(event) => draft.setFps(event.target.value as typeof fps)}
            >
              {NEW_FRAME_RATES.map((each) => (
                <option key={each} value={each}>
                  {t("newProject.format.fpsValue", { fps: each })}
                </option>
              ))}
            </select>
          </label>
          {invalid && (
            <p className={styles.formatProblem} role="status">
              {t("newProject.format.invalid")}
            </p>
          )}
        </div>

        <div className={host.buttons}>
          <button type="button" onClick={dismiss}>
            {t("dialog.cancel")}
          </button>
          <button type="submit" className={host.primary} disabled={!draft.canSubmit}>
            {t("newProject.submit")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * Where a new project goes: into this browser, or into a folder of its own in the place people chose
 * now or for the last one, as it will be called there. The browser only gives the name of a folder,
 * not where it is.
 */
function Place({
  folders,
  draft,
}: {
  readonly folders: ProjectFolders;
  readonly draft: NewProjectDraft;
}) {
  const { t } = useTranslation();
  const {
    name,
    place: chosen,
    folder: place,
  } = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  // What the folder is called there, for the place and the name it was looked up for.
  const [found, setFound] = useState<{ readonly for: string; readonly folder?: string }>();
  const wanted = name.trim();
  const lookingFor = place ? `${place.name}\n${wanted}` : undefined;
  const folder = found && found.for === lookingFor ? found.folder : undefined;
  // A moment after people stop typing the name.
  useEffect(() => {
    if (!place || wanted === "" || lookingFor === undefined) return;
    const over = new AbortController();
    const timer = setTimeout(() => {
      void folders.folderNameIn(place, wanted).then((inside) => {
        if (!over.signal.aborted)
          setFound({ for: lookingFor, ...(inside !== undefined && { folder: inside }) });
      });
    }, PREVIEW_DELAY_MS);
    return () => {
      over.abort();
      clearTimeout(timer);
    };
  }, [folders, place, wanted, lookingFor]);
  const choose = () =>
    // Right in the click: the browser asks for a folder only then. Without one, nothing changes.
    void folders.choosePlace(place).then((next) => {
      if (next) draft.setFolder(next);
    });
  return (
    <div className={styles.place}>
      <span>{t("newProject.location")}</span>
      <Segmented
        label={t("newProject.location")}
        className={styles.places}
        value={chosen}
        options={[
          { id: "browser", label: t("newProject.inBrowser") },
          { id: "folder", label: t("newProject.inFolder") },
        ]}
        onChange={(next) => {
          draft.setPlace(next);
          if (next === "folder" && !place) choose();
        }}
      />
      {chosen === "folder" && (
        <div className={styles.placeRow}>
          <span
            className={styles.placeName}
            data-none={place ? undefined : true}
            data-place=""
            data-new-folder={folder}
          >
            <FolderOpen size={14} aria-hidden />
            {place
              ? folder
                ? `${place.name} › ${folder}`
                : place.name
              : t("newProject.noLocation")}
          </span>
          <button type="button" className={styles.placeButton} onClick={choose}>
            {t(place ? "newProject.changeLocation" : "newProject.chooseLocation")}
          </button>
        </div>
      )}
    </div>
  );
}

/** How long after the last key the dialog looks at the place for the name of the folder. */
const PREVIEW_DELAY_MS = 250;
