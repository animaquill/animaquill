import type { LocalFolder } from "@animaquill/host";
import { NEW_FRAME_RATES } from "@animaquill/schema";
import { FolderOpen } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { DialogRequest } from "../workbench/dialogs.ts";
import type { ProjectFolders } from "../workbench/project-folders.ts";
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
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    nameInput.current?.focus();
    nameInput.current?.select();
    return () => element?.close();
  }, []);

  const dismiss = () => dialogs.answer(undefined);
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

        {projectFolders && <Place folders={projectFolders} name={name} />}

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
 * Where a new project goes: the place people put the last one, or chose now, and the folder of its
 * own it gets there, as it will be called. The browser only gives the name of a folder, not where
 * it is.
 */
function Place({ folders, name }: { readonly folders: ProjectFolders; readonly name: string }) {
  const { t } = useTranslation();
  const [place, setPlace] = useState<LocalFolder>();
  // What the folder is called there, for the place and the name it was looked up for.
  const [found, setFound] = useState<{ readonly for: string; readonly folder?: string }>();
  const wanted = name.trim();
  const lookingFor = place ? `${place.name}\n${wanted}` : undefined;
  const folder = found && found.for === lookingFor ? found.folder : undefined;
  useEffect(() => {
    let isCurrent = true;
    void folders.lastPlace().then((last) => {
      if (isCurrent && last) setPlace((chosen) => chosen ?? last);
    });
    return () => {
      isCurrent = false;
    };
  }, [folders]);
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
  return (
    <div className={styles.place} role="group" aria-label={t("newProject.location")}>
      <span>{t("newProject.location")}</span>
      <div className={styles.placeRow}>
        <span className={styles.placeName} data-none={place ? undefined : true} data-place="">
          <FolderOpen size={14} aria-hidden />
          {place ? place.name : t("newProject.noLocation")}
        </span>
        <button
          type="button"
          className={styles.placeButton}
          onClick={() =>
            // Right in the click: the browser asks for a folder only then.
            void folders.choosePlace().then((chosen) => {
              if (chosen) setPlace(chosen);
            })
          }
        >
          {t(place ? "newProject.changeLocation" : "newProject.chooseLocation")}
        </button>
      </div>
      {place && folder && (
        <span className={styles.placePreview} data-new-folder={folder}>
          {`${place.name} › ${folder}`}
        </span>
      )}
    </div>
  );
}

/** How long after the last key the dialog looks at the place for the name of the folder. */
const PREVIEW_DELAY_MS = 250;
