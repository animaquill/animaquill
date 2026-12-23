import {
  ArrowDown,
  ArrowUp,
  Captions,
  Download,
  EyeOff,
  FileInput,
  Languages,
  Lock,
  MoveHorizontal,
  Paintbrush,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { Button, IconButton } from "../parts/Button.tsx";
import { Empty } from "../parts/Empty.tsx";
import { Menu, PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { Select } from "../parts/Select.tsx";
import { TextField } from "../parts/TextField.tsx";
import { Tip } from "../parts/Tip.tsx";
import { withAi } from "../workbench/ai-menu.ts";
import { formatCombo } from "../workbench/keys.ts";
import { CaptionList } from "./CaptionList.tsx";
import styles from "./CaptionsPanel.module.css";
import type { CaptionEditor } from "./editor.ts";
import { trackLabel, type CaptionRow } from "./rows.ts";
import { ScriptDialog } from "./ScriptDialog.tsx";
import { ShiftBar } from "./ShiftBar.tsx";
import { StyleBubble } from "./StyleBubble.tsx";

interface MenuPlace {
  readonly x: number;
  readonly y: number;
  readonly groups: readonly (readonly MenuItem[])[];
}

interface LooksPlace {
  readonly anchor: DOMRect;
  readonly scope: "track" | "selected";
}

const FIND = "mod+f";

const inText = (target: EventTarget): boolean =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;

/** All captions of a track in a list, to go through, change and bring in and out. */
export function CaptionsPanel() {
  const workbench = useWorkbench();
  const { captions: editor, captionFiles: files, text, timeline } = workbench;
  const { t } = useTranslation();
  const { tracks, track, locked, hidden, rows, bilingual, selection, finding } =
    useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const { model } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const [shifting, setShifting] = useState(false);
  const script = useSyncExternalStore(files.subscribe, files.getPasting);
  const [menu, setMenu] = useState<MenuPlace>();
  const [looks, setLooks] = useState<LooksPlace>();
  const panel = useRef<HTMLDivElement>(null);

  // What people typed is written when the list goes away, as behind another tab.
  useEffect(() => () => editor.commit(), [editor]);

  if (!model) return null;
  const { rate } = model;

  const undo = (direction: "undo" | "redo") =>
    void workbench.actions.get(`edit.${direction}`)?.run();

  /** The selected ones that do not look as the others of the track do. */
  const ownLooks = () => {
    const { rows: now, selection: chosen } = editor.getSnapshot();
    return now.flatMap(({ id, styled }) => (styled && chosen.has(id) ? [id] : []));
  };
  const clearLooks = () => void text.clearOwnLook(ownLooks());

  const importFiles = () => void workbench.pickSubtitles();
  const importMenu = (): readonly (readonly MenuItem[])[] => [
    [
      { id: "file", label: t("captions.import.file"), run: importFiles },
      { id: "script", label: t("captions.import.script"), run: () => files.paste("") },
    ],
  ];
  const exportOf = (from: readonly string[]): readonly (readonly MenuItem[])[] => {
    const formats = ["srt", "vtt"] as const;
    if (!files.hasSecond(from)) {
      return [
        formats.map((format) => ({
          id: format,
          label: t(`captions.export.${format}`),
          run: () => files.save(format, "text", from),
        })),
      ];
    }
    return formats.map((format) =>
      (["both", "text", "second"] as const).map((which) => ({
        id: `${format}-${which}`,
        label: t("captions.export.as", {
          format: t(`captions.export.${format}`),
          which: t(`captions.export.${which}`),
        }),
        run: () => files.save(format, which, from),
      })),
    );
  };

  const labelOf = (id: string) => trackLabel(t, tracks, id);
  /** Of the only track, or first of which: the one that is shown, any other or all in one file. */
  const exportMenu = (): readonly (readonly MenuItem[])[] => {
    if (track === undefined || tracks.length < 2) return exportOf(tracks.map(({ id }) => id));
    const from = (id: string, label: string, chosen: readonly string[]): MenuItem => ({
      id,
      label,
      run: () => {},
      items: exportOf(chosen),
    });
    const others = tracks.filter(({ id }) => id !== track);
    return [
      [track, ...others.map(({ id }) => id)].map((id) => from(id, labelOf(id), [id])),
      [
        from(
          "all",
          t("captions.export.allTracks"),
          tracks.map(({ id }) => id),
        ),
      ],
    ];
  };

  /** The looks of only this caption, from the mark in its row. */
  const showLooks = (row: CaptionRow, anchor: DOMRect) => {
    editor.select(row.id, "only");
    setLooks({ anchor, scope: "selected" });
  };

  const openMenu = (event: MouseEvent, row: CaptionRow) => {
    if (inText(event.target)) {
      // Over a text the menu of the browser has what people look for there.
      const { target } = event;
      if (target instanceof HTMLTextAreaElement && target.selectionStart !== target.selectionEnd)
        return;
    }
    event.preventDefault();
    if (row.fresh) return;
    if (!selection.has(row.id)) editor.select(row.id, "only");
    const several = editor.getSnapshot().selection.size > 1;
    const isOff = { disabled: locked };
    const at = new DOMRect(event.clientX, event.clientY, 0, 0);
    const styling: readonly MenuItem[] = [
      {
        id: "style",
        label: t("captions.style.change"),
        run: () => setLooks({ anchor: at, scope: "selected" }),
        ...isOff,
      },
      ...(ownLooks().length > 0
        ? [{ id: "clearStyle", label: t("text.scope.follow"), run: clearLooks, ...isOff }]
        : []),
    ];
    const own: readonly (readonly MenuItem[])[] = several
      ? [
          [
            {
              id: "merge",
              label: t("captions.merge"),
              run: () => editor.mergeSelected(),
              disabled: !editor.canMerge,
            },
            ...styling,
          ],
        ]
      : [
          [
            {
              id: "add",
              label: t("captions.addAfter"),
              run: () => editor.addAfter(row.id),
              ...isOff,
            },
            {
              id: "mergeBefore",
              label: t("captions.mergeBefore"),
              run: () => editor.mergeWith(row.id, -1),
              disabled: locked || row.number === 1,
            },
            {
              id: "mergeAfter",
              label: t("captions.mergeAfter"),
              run: () => editor.mergeWith(row.id, 1),
              disabled: locked || row.number === rows.length,
            },
            ...styling,
          ],
        ];
    const groups = withAi(workbench, { kind: "clips", ids: [...editor.getSnapshot().selection] }, [
      ...own,
      [
        {
          id: "delete",
          label: t("captions.delete"),
          danger: true,
          shortcut: "Delete",
          run: () => editor.removeSelected(),
          ...isOff,
        },
      ],
    ]);
    setMenu({ x: event.clientX, y: event.clientY, groups });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      if (event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      event.stopPropagation();
      const { target } = event;
      const chosen =
        target instanceof HTMLTextAreaElement
          ? target.value.slice(target.selectionStart, target.selectionEnd)
          : "";
      // On the page right away, as people type on.
      flushSync(() => editor.startFinding(chosen.includes("\n") ? undefined : chosen));
      setShifting(false);
      // Open already, it takes the keyboard again.
      const field = panel.current?.querySelector<HTMLInputElement>("[data-find] input");
      field?.focus();
      field?.select();
    }
  };

  /** What people paste onto the list, and not into a text, becomes captions. */
  const onPaste = (event: ClipboardEvent) => {
    if (inText(event.target) || locked) return;
    const pasted = event.clipboardData.getData("text/plain");
    if (event.clipboardData.files.length > 0 || pasted.trim() === "") return;
    event.preventDefault();
    if (/\d\s*-->\s*\d/.test(pasted)) {
      const bytes = async () => new TextEncoder().encode(pasted);
      void files.import([{ name: t("captions.import.pasted"), bytes }]);
    } else files.paste(pasted);
  };

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const isEmpty = rows.length === 0;
  return (
    <div
      ref={panel}
      className={styles.panel}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        void workbench.importDropped(event.dataTransfer);
      }}
    >
      {!isEmpty && (
        <div className={styles.toolbar} role="toolbar" aria-label={t("panel.captions.title")}>
          {tracks.length > 1 && track !== undefined && (
            <Select
              className={styles.tracks}
              size="small"
              label={t("captions.track")}
              value={track}
              options={tracks.map(({ id }) => ({ id, label: labelOf(id) }))}
              onChange={(id) => editor.showTrack(id)}
            />
          )}
          <IconButton
            label={t("captions.add")}
            usage={t("captions.addHelp")}
            disabled={locked}
            onClick={() => editor.add()}
          >
            <Plus size={15} />
          </IconButton>
          <i className={styles.divider} aria-hidden />
          <Tip name={t("captions.import.title")} usage="">
            <Menu
              label={t("captions.import.title")}
              triggerClassName={styles.menu}
              trigger={<FileInput size={15} aria-hidden />}
              groups={importMenu}
            />
          </Tip>
          <Tip name={t("captions.export.title")} usage="">
            <Menu
              label={t("captions.export.title")}
              triggerClassName={styles.menu}
              trigger={<Download size={15} aria-hidden />}
              groups={exportMenu}
            />
          </Tip>
          <i className={styles.divider} aria-hidden />
          <IconButton
            label={t("captions.style.track")}
            usage={t("captions.style.help")}
            pressed={looks?.scope === "track"}
            disabled={locked}
            onClick={(event) =>
              setLooks({ anchor: event.currentTarget.getBoundingClientRect(), scope: "track" })
            }
          >
            <Paintbrush size={15} />
          </IconButton>
          <IconButton
            label={t("captions.bilingual")}
            usage={t("captions.bilingualHelp")}
            pressed={bilingual}
            onClick={() => editor.setBilingual(!bilingual)}
          >
            <Languages size={15} />
          </IconButton>
          <IconButton
            label={t("captions.shift.title")}
            usage={t("captions.shift.help")}
            pressed={shifting}
            disabled={locked}
            onClick={() => {
              editor.stopFinding();
              setShifting(!shifting);
            }}
          >
            <MoveHorizontal size={15} />
          </IconButton>
          <IconButton
            label={t("captions.find.title")}
            shortcut={formatCombo(FIND, workbench.keybindings.platform)}
            pressed={finding !== undefined}
            onClick={() => {
              setShifting(false);
              if (finding) editor.stopFinding();
              else editor.startFinding();
            }}
          >
            <Search size={15} />
          </IconButton>
          <span className={styles.count}>{t("captions.count", { count: rows.length })}</span>
        </div>
      )}
      {finding && !isEmpty && <FindBar editor={editor} />}
      {shifting && !isEmpty && <ShiftBar editor={editor} onClose={() => setShifting(false)} />}
      {locked && (
        <div className={styles.locked}>
          <Lock size={13} aria-hidden />
          <span>{t("captions.locked")}</span>
          <Button size="small" onClick={() => editor.unlock()}>
            {t("captions.unlock")}
          </Button>
        </div>
      )}
      {hidden && !isEmpty && (
        <div className={styles.locked}>
          <EyeOff size={13} aria-hidden />
          <span>{t("captions.hidden")}</span>
          <Button size="small" onClick={() => editor.unhide()}>
            {t("captions.unhide")}
          </Button>
        </div>
      )}
      {isEmpty ? (
        <Empty
          icon={<Captions size={20} />}
          actions={
            !locked && (
              <>
                <Button onClick={() => editor.add()}>{t("captions.empty.add")}</Button>
                <Button onClick={importFiles}>{t("captions.empty.import")}</Button>
                <Button onClick={() => files.paste("")}>{t("captions.empty.script")}</Button>
              </>
            )
          }
        >
          {t("captions.empty.title")}
        </Empty>
      ) : (
        <CaptionList
          editor={editor}
          timeline={timeline}
          rate={rate}
          onMenu={openMenu}
          onLooks={showLooks}
          onUndo={undo}
        />
      )}
      {selection.size > 1 && !locked && (
        <div className={styles.chosen} role="toolbar" aria-label={t("captions.chosenTools")}>
          <span>{t("captions.chosen", { count: selection.size })}</span>
          <Button
            size="small"
            kind="bare"
            disabled={!editor.canMerge}
            onClick={() => editor.mergeSelected()}
          >
            {t("captions.merge")}
          </Button>
          <Button
            size="small"
            kind="bare"
            onClick={() => {
              editor.stopFinding();
              setShifting(true);
            }}
          >
            {t("captions.shift.title")}
          </Button>
          <Button
            size="small"
            kind="bare"
            onClick={(event) =>
              setLooks({ anchor: event.currentTarget.getBoundingClientRect(), scope: "selected" })
            }
          >
            {t("captions.style.title")}
          </Button>
          {ownLooks().length > 0 && (
            <Button size="small" kind="bare" onClick={clearLooks}>
              {t("text.scope.follow")}
            </Button>
          )}
          <Button size="small" kind="bare" onClick={() => editor.removeSelected()}>
            {t("captions.delete")}
          </Button>
          <IconButton
            size="small"
            label={t("captions.clearSelection")}
            onClick={() => timeline.clearSelection()}
          >
            <X size={13} />
          </IconButton>
        </div>
      )}
      {script !== undefined && (
        <ScriptDialog
          text={script}
          editor={editor}
          files={files}
          timeline={timeline}
          onClose={() => files.paste(undefined)}
        />
      )}
      {looks && <StyleBubble {...looks} onClose={() => setLooks(undefined)} />}
      {menu && (
        <PopupMenu
          label={t("captions.menu")}
          x={menu.x}
          y={menu.y}
          groups={menu.groups}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
}

/** Looks for words in the captions and puts others in their place. */
function FindBar({ editor }: { readonly editor: CaptionEditor }) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { finding, locked } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  if (!finding) return null;
  const { find, by, matches, at } = finding;
  const count = matches.length;

  const close = () => {
    const { active } = editor.getSnapshot();
    editor.stopFinding();
    if (active !== undefined) editor.goTo(active, "row");
  };
  const replaceAll = async () => {
    const places = await editor.replaceAll();
    if (places > 0) workbench.notifications.push(t("captions.find.replaced", { count: places }));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (event.target === field.current) editor.stepMatch(event.shiftKey ? -1 : 1);
      else editor.replaceOne();
    }
  };
  const isOff = locked || count === 0;
  return (
    <div className={styles.bar} data-find="" role="search" onKeyDown={onKeyDown}>
      <div className={styles.pair}>
        <TextField
          ref={field}
          type="search"
          size="small"
          label={t("captions.find.find")}
          placeholder={t("captions.find.find")}
          value={find}
          onChange={(text) => editor.setFind(text)}
        />
        <span className={styles.found} aria-live="polite" data-none={(find && !count) || undefined}>
          {find === ""
            ? ""
            : count === 0
              ? t("captions.find.none")
              : `${at === undefined ? "–" : at + 1}/${count}`}
        </span>
        <IconButton
          size="small"
          label={t("captions.find.previous")}
          shortcut="Shift+Enter"
          disabled={count === 0}
          onClick={() => editor.stepMatch(-1)}
        >
          <ArrowUp size={13} />
        </IconButton>
        <IconButton
          size="small"
          label={t("captions.find.next")}
          shortcut="Enter"
          disabled={count === 0}
          onClick={() => editor.stepMatch(1)}
        >
          <ArrowDown size={13} />
        </IconButton>
      </div>
      <div className={styles.pair}>
        <TextField
          size="small"
          label={t("captions.find.by")}
          placeholder={t("captions.find.by")}
          value={by}
          onChange={(text) => editor.setBy(text)}
        />
        <Button size="small" disabled={isOff} onClick={() => editor.replaceOne()}>
          {t("captions.find.one")}
        </Button>
        <Button size="small" disabled={isOff} onClick={() => void replaceAll()}>
          {t("captions.find.all")}
        </Button>
        <IconButton size="small" label={t("captions.find.close")} onClick={close}>
          <X size={13} />
        </IconButton>
      </div>
    </div>
  );
}
