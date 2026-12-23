import {
  orderedSections,
  projectFrameRate,
  timelineLength,
  type ProjectState,
  type ProjectStore,
} from "@animaquill/core";
import { PROJECT_LIMITS, formatTime, parseTime, toSeconds } from "@animaquill/schema";
import { Lock, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useWorkbench } from "../app/context.ts";
import { Choice, Segmented } from "../settings/parts.tsx";
import settings from "../settings/Settings.module.css";
import { frameSeconds } from "../timeline/frames.ts";
import {
  FRAME_RATES,
  SAFE_AREAS,
  isFrameRate,
  isSafeSide,
  isSize,
  rateLabel,
  ratioOf,
  safeAreaChoice,
  sameRate,
  type SafeAreaChoice,
  FORMAT_SHAPES,
} from "./changes.ts";
import { CommitText, ColorPick, Facts, Group, Row, Small, length, moment } from "./parts.tsx";
import styles from "./Project.module.css";
import { Segmented as Shapes } from "../parts/Segmented.tsx";

type Manifest = ProjectState["manifest"];
type ProjectFormat = Manifest["formats"][number];
type Tag = NonNullable<Manifest["tags"]>[number];
type Credit = NonNullable<Manifest["credits"]>[number];

interface GroupProps {
  readonly store: ProjectStore;
  readonly locked: boolean;
}

const noSubscription = () => () => {};
const nothing = () => undefined;

// ---- 常规

/** The folder of the open project on this computer, which keeps its name whatever the project's is. */
function useFolderName(): string | undefined {
  const { projectFolders } = useWorkbench();
  const folders = useSyncExternalStore(
    projectFolders?.subscribe ?? noSubscription,
    projectFolders?.getSnapshot ?? nothing,
  );
  return folders?.open?.record.folder.name;
}

/** When the project last changed, as far as this browser knows. */
function useUpdatedAt(): number | undefined {
  const workbench = useWorkbench();
  const [updated, setUpdated] = useState<number>();
  useEffect(() => {
    let live = true;
    const key = workbench.session.key;
    void workbench.projects
      .list()
      .catch(() => [])
      .then((list) => live && setUpdated(list.find((each) => each.id === key)?.updatedAt));
    return () => {
      live = false;
    };
  }, [workbench]);
  return updated;
}

export function GeneralGroup({ store, locked: disabled }: GroupProps) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const state = useProject(store);
  const folder = useFolderName();
  const updatedAt = useUpdatedAt();
  if (!state) return null;
  const { manifest } = state;
  return (
    <Group title={t("projectProps.groups.general")}>
      <Row
        id="name"
        name={t("projectProps.general.name")}
        help={
          folder !== undefined &&
          t("projectProps.general.nameHelpFolder", {
            folder,
            interpolation: { escapeValue: false },
          })
        }
      >
        <CommitText
          label={t("project.nameLabel")}
          value={manifest.name}
          disabled={disabled}
          width={260}
          onCommit={(name) => projectEdits.rename(name)}
        />
      </Row>
      <Row
        id="description"
        name={t("projectProps.general.description")}
        help={t("projectProps.general.descriptionHelp")}
        wide
        below={
          <CommitText
            label={t("projectProps.general.description")}
            maxLength={PROJECT_LIMITS.description}
            value={manifest.description ?? ""}
            multiline
            disabled={disabled}
            className={styles.wideText}
            placeholder={t("projectProps.general.descriptionPlaceholder")}
            onCommit={(description) => projectEdits.setDescription(description)}
          />
        }
      />
      <CreditsRow credits={manifest.credits ?? []} disabled={disabled} />
      <TagsRow tags={manifest.tags ?? []} />
      <Row id="updated" name={t("projectProps.general.updated")}>
        <span className={settings.value}>{moment(updatedAt)}</span>
      </Row>
    </Group>
  );
}

/** Who did what: rows of a role and a name; one without a name waits here until it has one. */
function CreditsRow({ credits, disabled }: { credits: readonly Credit[]; disabled: boolean }) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const [rows, setRows] = useState<readonly Credit[]>(credits);
  // What others change comes in, as the rows of the project.
  const [was, setWas] = useState(credits);
  if (was !== credits) {
    setWas(credits);
    setRows(credits);
  }
  const commit = (next: readonly Credit[]) => {
    setRows(next);
    const whole = next.filter((credit) => credit.name.trim() !== "");
    if (JSON.stringify(whole) === JSON.stringify(credits)) return true;
    return projectEdits.setCredits(
      whole.map(({ role, name }) => ({ role: role.trim(), name: name.trim() })),
    );
  };
  const change = (index: number, field: keyof Credit, value: string) =>
    commit(rows.map((row, at) => (at === index ? { ...row, [field]: value } : row)));
  return (
    <Row
      id="credits"
      name={t("projectProps.general.credits")}
      help={t("projectProps.general.creditsHelp")}
      wide
      below={
        <div className={styles.list} data-testid="project-credits">
          {rows.map((credit, index) => (
            <div key={index} className={styles.listRow}>
              <CommitText
                label={t("projectProps.general.creditRole", { number: index + 1 })}
                maxLength={PROJECT_LIMITS.name}
                value={credit.role}
                placeholder={t("projectProps.general.rolePlaceholder")}
                disabled={disabled}
                width={140}
                onCommit={(value) => change(index, "role", value)}
              />
              <CommitText
                label={t("projectProps.general.creditName", { number: index + 1 })}
                maxLength={PROJECT_LIMITS.name}
                value={credit.name}
                placeholder={t("projectProps.general.namePlaceholder")}
                disabled={disabled}
                className={styles.grow}
                onCommit={(value) => change(index, "name", value)}
              />
              <Small
                label={t("projectProps.general.removeCredit", { number: index + 1 })}
                disabled={disabled}
                onClick={() => commit(rows.filter((_, at) => at !== index))}
              >
                <Trash2 size={12} aria-hidden />
              </Small>
            </div>
          ))}
          <div>
            <Small
              disabled={disabled || rows.length >= PROJECT_LIMITS.credits}
              onClick={() => setRows([...rows, { role: "", name: "" }])}
            >
              <Plus size={12} aria-hidden /> {t("projectProps.general.addCredit")}
            </Small>
          </div>
        </div>
      }
    />
  );
}

/**
 * The tags of the project, each with its colour, and whether it locks the project: only people
 * change them, and locking and unlocking are asked about first. They stay changeable while a
 * tag locks the project, as that is the way to unlock it.
 */
function TagsRow({ tags }: { tags: readonly Tag[] }) {
  const { projectEdits, dialogs } = useWorkbench();
  const { t } = useTranslation();
  const set = (next: readonly Tag[]) => void projectEdits.setTags(next);
  const change = (index: number, tag: Tag) =>
    set(tags.map((each, at) => (at === index ? tag : each)));
  const add = async () => {
    const name = await dialogs.prompt({
      title: t("projectProps.tags.addTitle"),
      confirm: t("projectProps.tags.add"),
    });
    if (name) set([...tags, { name }]);
  };
  return (
    <Row
      id="tags"
      name={t("projectProps.general.tags")}
      help={t("projectProps.general.tagsHelp")}
      wide
      below={
        <div className={styles.list} data-testid="project-tags">
          {tags.length === 0 && (
            <span className={settings.note}>{t("projectProps.tags.none")}</span>
          )}
          {tags.map((tag, index) => (
            <div key={`${index}:${tag.name}`} className={styles.listRow} data-tag={tag.name}>
              <ColorPick
                label={t("projectProps.tags.color", { name: tag.name })}
                value={tag.color ?? "#8b949e"}
                onPick={(color) => change(index, { ...tag, color })}
              />
              <CommitText
                label={t("projectProps.tags.name", { number: index + 1 })}
                value={tag.name}
                className={styles.grow}
                onCommit={(name) => {
                  if (name.trim() === "") return false;
                  change(index, { ...tag, name: name.trim() });
                  return true;
                }}
              />
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={tag.locked === true}
                  onChange={(event) => {
                    const { locked: _, ...rest } = tag;
                    change(index, event.target.checked ? { ...rest, locked: true } : rest);
                  }}
                />
                <Lock size={12} aria-hidden /> {t("projectProps.tags.locks")}
              </label>
              <Small
                label={t("projectProps.tags.remove", { name: tag.name })}
                onClick={() => set(tags.filter((_, at) => at !== index))}
              >
                <Trash2 size={12} aria-hidden />
              </Small>
            </div>
          ))}
          <div>
            <Small onClick={() => void add()}>
              <Plus size={12} aria-hidden /> {t("projectProps.tags.add")}
            </Small>
          </div>
        </div>
      }
    />
  );
}

// ---- 画面和帧率

/** A format being changed, with its fields as typed. */
interface FormatDraft {
  readonly index: number;
  readonly name: string;
  readonly width: string;
  readonly height: string;
  readonly fps: string;
}

const draftOf = (format: ProjectFormat, index: number): FormatDraft => ({
  index,
  name: format.name,
  width: String(format.width),
  height: String(format.height),
  fps: format.fps,
});

export function PictureGroup({ store, locked: disabled }: GroupProps) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const state = useProject(store);
  const [draft, setDraft] = useState<FormatDraft>();
  if (!state) return null;
  const { manifest } = state;
  const { formats } = manifest;
  const [first] = formats;
  const alone = formats.length === 1;

  const save = async (edit: FormatDraft) => {
    if (!isSize(edit.width) || !isSize(edit.height) || !isFrameRate(edit.fps)) return;
    const next = formats.map((format, at) =>
      at === edit.index
        ? {
            ...format,
            name: edit.name.trim() || t("projectProps.formats.unnamed"),
            width: Number(edit.width),
            height: Number(edit.height),
            fps: edit.fps.trim(),
          }
        : format,
    );
    if (await projectEdits.setFormats(next)) setDraft(undefined);
  };
  const editor = draft && (
    <FormatEditor
      draft={draft}
      named={!alone}
      onChange={setDraft}
      onSave={(edit) => void save(edit)}
      onCancel={() => setDraft(undefined)}
    />
  );

  return (
    <Group title={t("projectProps.groups.picture")}>
      {alone && first ? (
        <Row id="formats" name={t("projectProps.formats.title")} below={editor}>
          {!draft && (
            <>
              <span className={settings.value}>
                {first.width} × {first.height} · {ratioOf(first.width, first.height)}
              </span>
              <span data-format-edit={0}>
                <Small
                  disabled={disabled}
                  label={t("projectProps.formats.change")}
                  onClick={() => setDraft(draftOf(first, 0))}
                >
                  {t("projectProps.formats.edit")}
                </Small>
              </span>
            </>
          )}
        </Row>
      ) : (
        <Row
          id="formats"
          name={t("projectProps.formats.title")}
          help={t("projectProps.formats.help")}
          wide
          below={
            <div className={styles.table} role="table" aria-label={t("projectProps.formats.title")}>
              {formats.map((format, index) =>
                draft?.index === index ? (
                  <div key={format.id}>{editor}</div>
                ) : (
                  <FormatRow
                    key={format.id}
                    format={format}
                    index={index}
                    disabled={disabled}
                    onEdit={() => setDraft(draftOf(format, index))}
                    onMakeMain={() =>
                      void projectEdits.setFormats([
                        format,
                        ...formats.filter((_, at) => at !== index),
                      ])
                    }
                    onRemove={() =>
                      void projectEdits.setFormats(formats.filter((_, at) => at !== index))
                    }
                  />
                ),
              )}
            </div>
          }
        />
      )}
      <FrameRateRow fps={projectFrameRate(manifest)} disabled={disabled} />
      <BackgroundRow state={state} disabled={disabled} />
      <SafeAreaRow formats={formats} disabled={disabled} />
    </Group>
  );
}

/** One of several formats, as a project made elsewhere can have. */
function FormatRow(props: {
  readonly format: ProjectFormat;
  readonly index: number;
  readonly disabled: boolean;
  readonly onEdit: () => void;
  readonly onMakeMain: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { format, disabled } = props;
  const isMain = props.index === 0;
  return (
    <div className={styles.tableRow} role="row" data-format={format.id}>
      <span className={styles.cellName} role="cell">
        {format.name}
        {isMain && <span className={styles.badge}>{t("projectProps.formats.main")}</span>}
      </span>
      <span className={styles.cellMono} role="cell">
        {format.width} × {format.height}
      </span>
      <span role="cell">{t("projectProps.formats.fps", { fps: rateLabel(format.fps) })}</span>
      <span className={styles.cellActions} role="cell">
        {!isMain && (
          <Small disabled={disabled} onClick={props.onMakeMain}>
            {t("projectProps.formats.makeMain")}
          </Small>
        )}
        <span data-format-edit={props.index}>
          <Small
            disabled={disabled}
            label={t("projectProps.formats.editLabel", { name: format.name })}
            onClick={props.onEdit}
          >
            {t("projectProps.formats.edit")}
          </Small>
        </span>
        <Small
          danger
          disabled={disabled}
          label={t("projectProps.formats.removeLabel", { name: format.name })}
          onClick={props.onRemove}
        >
          <Trash2 size={12} aria-hidden />
        </Small>
      </span>
    </div>
  );
}

function FormatEditor(props: {
  readonly draft: FormatDraft;
  /** Whether its name matters: only among several. */
  readonly named: boolean;
  readonly onChange: (draft: FormatDraft) => void;
  readonly onSave: (draft: FormatDraft) => void;
  readonly onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { draft, onChange } = props;
  const field = (
    key: "name" | "width" | "height" | "fps",
    label: string,
    valid: boolean,
    width: number,
  ) => (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        maxLength={key === "name" ? PROJECT_LIMITS.name : undefined}
        className={styles.text}
        aria-label={label}
        aria-invalid={!valid || undefined}
        spellCheck={false}
        value={draft[key]}
        style={{ width }}
        onChange={(event) => onChange({ ...draft, [key]: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            props.onSave(draft);
          }
        }}
      />
    </label>
  );
  const sized = isSize(draft.width) && isSize(draft.height);
  const shape = FORMAT_SHAPES.find(
    ({ width, height }) => width === Number(draft.width) && height === Number(draft.height),
  );
  // The button that opened this is gone: the keyboard goes on here, and back there afterwards.
  const root = useRef<HTMLDivElement>(null);
  const { index } = draft;
  useEffect(() => {
    root.current?.querySelector<HTMLInputElement>("input")?.focus();
    const page = root.current?.closest("[data-property]");
    return () => {
      requestAnimationFrame(() =>
        page?.querySelector<HTMLButtonElement>(`[data-format-edit="${index}"] button`)?.focus(),
      );
    };
  }, [index]);
  return (
    <div
      ref={root}
      className={styles.editor}
      data-testid="format-editor"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        props.onCancel();
      }}
    >
      <span className={styles.shapes}>
        <Shapes
          label={t("projectProps.formats.shape")}
          value={shape?.id}
          options={FORMAT_SHAPES.map(({ id }) => ({
            id,
            label: t(`projectProps.formats.preset.${id}`),
          }))}
          onChange={(id) => {
            const picked = FORMAT_SHAPES.find((each) => each.id === id);
            if (!picked) return;
            onChange({ ...draft, width: String(picked.width), height: String(picked.height) });
          }}
        />
        {sized && (
          <span className={styles.cellMuted}>
            {ratioOf(Number(draft.width), Number(draft.height))}
          </span>
        )}
      </span>
      {props.named && field("name", t("projectProps.formats.name"), true, 140)}
      {field("width", t("projectProps.formats.width"), isSize(draft.width), 72)}
      {field("height", t("projectProps.formats.height"), isSize(draft.height), 72)}
      {field("fps", t("projectProps.formats.exportFps"), isFrameRate(draft.fps), 90)}
      <span className={styles.cellActions}>
        <Small onClick={props.onCancel}>{t("dialog.cancel")}</Small>
        <button
          type="button"
          className={settings.primary}
          disabled={!sized || !isFrameRate(draft.fps)}
          onClick={() => props.onSave(draft)}
        >
          {t("projectProps.formats.save")}
        </button>
      </span>
    </div>
  );
}

/** The rate of editing: the common ones to pick, or one of people's own. */
function FrameRateRow({ fps, disabled }: { fps: string; disabled: boolean }) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const known = FRAME_RATES.find((each) => sameRate(each.value, fps));
  const [custom, setCustom] = useState(known === undefined);
  const [was, setWas] = useState(fps);
  if (was !== fps) {
    setWas(fps);
    setCustom(known === undefined);
  }
  return (
    <Row id="fps" name={t("projectProps.fps.name")} help={t("projectProps.fps.help")}>
      <Choice
        label={t("projectProps.fps.name")}
        value={custom ? "custom" : (known?.value ?? "custom")}
        disabled={disabled}
        options={[
          ...FRAME_RATES.map(({ value, label }) => ({
            value,
            label: t("projectProps.formats.fps", { fps: label }),
          })),
          { value: "custom", label: t("projectProps.fps.custom") },
        ]}
        onChange={(value) => {
          if (value === "custom") return setCustom(true);
          void projectEdits.setFrameRate(value);
        }}
      />
      {custom && (
        <CommitText
          label={t("projectProps.fps.customLabel")}
          value={fps}
          disabled={disabled}
          width={110}
          placeholder="30000/1001"
          onCommit={(value) =>
            isFrameRate(value) ? projectEdits.setFrameRate(value).then(() => true) : false
          }
        />
      )}
    </Row>
  );
}

/** One background for every timeline, as most projects have; a timeline of its own in its group. */
function BackgroundRow({ state, disabled }: { state: ProjectState; disabled: boolean }) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const colors = [
    ...new Set(Object.values(state.timelines).map((each) => each.background ?? "#000000")),
  ];
  const [only] = colors;
  return (
    <Row
      id="background"
      name={t("projectProps.background.name")}
      help={Object.keys(state.timelines).length > 1 && t("projectProps.background.help")}
      below={
        colors.length > 1 && (
          <span className={settings.note}>{t("projectProps.background.differ")}</span>
        )
      }
    >
      <ColorPick
        label={t("projectProps.background.name")}
        value={colors.length === 1 && only ? only : "#000000"}
        disabled={disabled}
        onPick={(color) => projectEdits.setBackground(color)}
      />
      <Small disabled={disabled} onClick={() => projectEdits.setBackground(null)}>
        {t("projectProps.background.black")}
      </Small>
    </Row>
  );
}

/** The safe area of the master, which the preview draws as a frame. */
function SafeAreaRow({
  formats,
  disabled,
}: {
  formats: readonly ProjectFormat[];
  disabled: boolean;
}) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const [master] = formats;
  const choice = safeAreaChoice(master);
  if (!master) return null;
  const area = master.safeArea ?? SAFE_AREAS.action;
  const write = (safeArea: ProjectFormat["safeArea"] | undefined) => {
    const { safeArea: _, ...rest } = master;
    const next = safeArea ? { ...rest, safeArea } : rest;
    void projectEdits.setFormats([next, ...formats.slice(1)]);
  };
  const pick = (value: SafeAreaChoice) => {
    if (value === choice) return;
    if (value === "none") write(undefined);
    else if (value === "custom") write({ ...area });
    else write({ ...SAFE_AREAS[value] });
  };
  const side = (key: "top" | "right" | "bottom" | "left") => (
    <label key={key} className={styles.field}>
      <span>{t(`projectProps.safe.${key}`)}</span>
      <CommitText
        label={t(`projectProps.safe.${key}`)}
        value={String(Math.round(area[key] * 1000) / 10)}
        disabled={disabled}
        width={56}
        onCommit={(text) => {
          const percent = Number(text);
          const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
          if (text.trim() === "" || !isSafeSide(percent, area[opposite[key]])) return false;
          write({ ...area, [key]: percent / 100 });
          return true;
        }}
      />
      <span className={settings.unit}>%</span>
    </label>
  );
  return (
    <Row
      id="safeArea"
      name={t("projectProps.safe.name")}
      help={t("projectProps.safe.help")}
      below={
        choice === "custom" && (
          <div className={styles.sides}>
            {(["top", "right", "bottom", "left"] as const).map(side)}
          </div>
        )
      }
    >
      <Segmented<SafeAreaChoice>
        label={t("projectProps.safe.name")}
        value={choice}
        disabled={disabled}
        options={(["none", "action", "title", "custom"] as const).map((value) => ({
          value,
          label: t(`projectProps.safe.${value}`),
        }))}
        onChange={pick}
      />
    </Row>
  );
}

// ---- 时间轴

export function TimelinesGroup({ store, locked: disabled }: GroupProps) {
  const { projectEdits } = useWorkbench();
  const { t } = useTranslation();
  const state = useProject(store);
  if (!state) return null;
  const { timelines } = state.manifest;
  const several = timelines.length > 1;
  return (
    <Group title={t("projectProps.groups.timelines")}>
      {several && <p className={settings.intro}>{t("projectProps.timelines.intro")}</p>}
      {timelines.map((id, index) => {
        const timeline = state.timelines[id];
        if (!timeline) {
          return (
            <Row
              key={id}
              id={`timeline:${id}`}
              name={id}
              help={t("projectProps.timelines.missing")}
            />
          );
        }
        const markers = Object.keys(timeline.markers).length;
        return (
          <Row
            key={id}
            id={`timeline:${id}`}
            name={timeline.name}
            wide
            below={
              <div className={styles.timeline} data-timeline={id}>
                <label className={styles.field}>
                  <span>{t("projectProps.timelines.name")}</span>
                  <CommitText
                    label={t("projectProps.timelines.nameLabel", { id })}
                    value={timeline.name}
                    disabled={disabled}
                    width={200}
                    onCommit={(name) => projectEdits.renameTimeline(id, name)}
                  />
                </label>
                <Facts
                  items={[
                    [
                      t("projectProps.timelines.length"),
                      length(t, toSeconds(timelineLength(timeline))),
                    ],
                    [
                      t("projectProps.timelines.sections"),
                      t("projectProps.timelines.count", {
                        count: orderedSections(timeline).length,
                      }),
                    ],
                    [
                      t("projectProps.timelines.markers"),
                      t("projectProps.timelines.count", { count: markers }),
                    ],
                  ]}
                />
                {several && (
                  <label className={styles.check}>
                    <input
                      type="radio"
                      name="default-timeline"
                      checked={index === 0}
                      disabled={disabled}
                      onChange={() => projectEdits.setDefaultTimeline(id)}
                    />
                    {t("projectProps.timelines.default")}
                  </label>
                )}
                <span className={styles.field}>
                  <span>{t("projectProps.timelines.background")}</span>
                  <ColorPick
                    label={t("projectProps.timelines.backgroundLabel", { name: timeline.name })}
                    value={timeline.background ?? "#000000"}
                    disabled={disabled}
                    onPick={(color) => projectEdits.setTimelineBackground(id, color)}
                  />
                </span>
              </div>
            }
          />
        );
      })}
    </Group>
  );
}

// ---- 封面

export function CoverGroup({ store, locked: disabled }: GroupProps) {
  const workbench = useWorkbench();
  const { projectEdits, timeline: editor } = workbench;
  const { t } = useTranslation();
  const state = useProject(store);
  const picture = useCoverPicture();
  if (!state) return null;
  const { cover, timelines } = state.manifest;
  const { key } = workbench.session;
  const named = (id: string) => state.timelines[id]?.name ?? id;
  const fromPlayhead = () => {
    const model = editor.getSnapshot().model;
    if (!model) return;
    const seconds = frameSeconds(editor.shownFrame, model.rate);
    const time = formatTime(parseTime(String(Math.max(0, Math.round(seconds * 1000) / 1000))));
    projectEdits.setCover({ timeline: model.id, time });
  };
  return (
    <Group title={t("projectProps.groups.cover")}>
      <p className={settings.intro}>{t("projectProps.cover.intro")}</p>
      <Row
        id="coverFrame"
        name={t("projectProps.cover.frame")}
        help={t("projectProps.cover.frameHelp")}
        wide
        below={
          <div className={styles.timeline}>
            <Segmented<"auto" | "chosen">
              label={t("projectProps.cover.frame")}
              value={cover ? "chosen" : "auto"}
              disabled={disabled}
              options={[
                { value: "auto", label: t("projectProps.cover.auto") },
                { value: "chosen", label: t("projectProps.cover.chosen") },
              ]}
              onChange={(value) => {
                if (value === "auto") projectEdits.setCover(null);
                else fromPlayhead();
              }}
            />
            {cover && (
              <>
                <Choice
                  label={t("projectProps.cover.timeline")}
                  value={cover.timeline}
                  disabled={disabled}
                  options={timelines.map((id) => ({ value: id, label: named(id) }))}
                  onChange={(timeline) => projectEdits.setCover({ timeline, time: "0" })}
                />
                <label className={styles.field}>
                  <span>{t("projectProps.cover.time")}</span>
                  <CommitText
                    label={t("projectProps.cover.time")}
                    value={cover.time}
                    disabled={disabled}
                    width={90}
                    onCommit={(time) => {
                      try {
                        return projectEdits.setCover({
                          timeline: cover.timeline,
                          time: formatTime(parseTime(time.trim())),
                        });
                      } catch {
                        return false;
                      }
                    }}
                  />
                </label>
              </>
            )}
            <Small disabled={disabled} onClick={fromPlayhead}>
              {t("projectProps.cover.playhead")}
            </Small>
          </div>
        }
      />
      <Row
        id="coverPicture"
        name={t("projectProps.cover.picture")}
        help={t("projectProps.cover.pictureHelp")}
        wide
        below={
          <div className={styles.cover}>
            {picture.url ? (
              <img
                className={styles.coverImage}
                src={picture.url}
                alt={t("projectProps.cover.now")}
              />
            ) : (
              <span className={styles.coverEmpty}>{t("projectProps.cover.noneYet")}</span>
            )}
            <div className={styles.coverSide}>
              <span className={settings.note}>
                {picture.chosen ? t("projectProps.cover.isChosen") : t("projectProps.cover.isAuto")}
              </span>
              {key !== undefined && workbench.canChooseCovers ? (
                <span className={styles.cellActions}>
                  <Small disabled={disabled} onClick={() => void workbench.chooseCover(key)}>
                    {t("projectProps.cover.choose")}
                  </Small>
                  {picture.chosen && (
                    <Small disabled={disabled} onClick={() => void workbench.restoreAutoCover(key)}>
                      {t("projectProps.cover.restore")}
                    </Small>
                  )}
                </span>
              ) : (
                <span className={settings.note}>{t("projectProps.cover.cannotChoose")}</span>
              )}
            </div>
          </div>
        }
      />
    </Group>
  );
}

/** The cover the start page shows for the open project, as this browser keeps it. */
function useCoverPicture(): { url: string | undefined; chosen: boolean } {
  const workbench = useWorkbench();
  const [shown, setShown] = useState<{ url: string | undefined; chosen: boolean }>({
    url: undefined,
    chosen: false,
  });
  useEffect(() => {
    const covers = workbench.coverStore;
    const key = workbench.session.key;
    if (!covers || key === undefined) return;
    let url: string | undefined;
    let live = true;
    const read = () =>
      void covers
        .read([key])
        .then((kept) => {
          if (!live) return;
          const cover = kept.get(key);
          if (url) URL.revokeObjectURL(url);
          url = cover ? URL.createObjectURL(cover.picture) : undefined;
          setShown({ url, chosen: cover?.chosen === true });
        })
        .catch(() => {});
    read();
    const stop = covers.listen((changed) => changed === key && read());
    return () => {
      live = false;
      stop();
      if (url) URL.revokeObjectURL(url);
    };
  }, [workbench]);
  return shown;
}
