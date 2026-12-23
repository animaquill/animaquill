import { usesOf, type ResourceUse } from "@animaquill/core";
import { builtInFont } from "@animaquill/fonts";
import { describeMissing, describeMissingEffect, type Asset } from "@animaquill/schema";
import { FileQuestion } from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { AuditionBar } from "../audition/AuditionControls.tsx";
import { AuditionScreen } from "../audition/AuditionScreen.tsx";
import { auditionVersion } from "../audition/plan.ts";
import type { AuditionPlayer, PlayerSnapshot } from "../audition/player.ts";
import { EffectIcon, SoundEffectIcon } from "../panels/EffectsPanel.tsx";
import { TransitionIcon } from "../panels/TransitionsPanel.tsx";
import { formatSize } from "../transfer/transfer.ts";
import { useCurrentPictures } from "../panels/use-current-pictures.ts";
import { AssetPicture, lengthText, type Progress } from "./ProjectIcon.tsx";
import { as, usedOf, useResourceCatalog, type ResourceItem } from "./catalog.ts";
import { isSoundEffect } from "./effects.ts";
import { parseTags, type ProjectItem } from "./project-resources.ts";
import { canPlace, usePlacing } from "./placing.ts";
import { useResourceActions } from "./resource-actions.ts";
import { Button } from "../parts/Button.tsx";
import { Chip } from "../parts/Chip.tsx";
import { Select } from "../parts/Select.tsx";
import type { Resource } from "./resources.ts";
import { resourceTypeName } from "./type-names.ts";
import { labelOfUse } from "./use-text.ts";
import styles from "./ResourceInspector.module.css";

const plain = { interpolation: { escapeValue: false } } as const;

/** At most this many places where something is used are listed. */
const USES_SHOWN = 50;

/** The picture of what comes with the editor, moving under the pointer. */
function BuiltInPicture({ resource }: { readonly resource: Resource<ResourceItem> }) {
  const [playing, setPlaying] = useState(false);
  const watched = useCurrentPictures<HTMLDivElement>(true);
  const { data } = resource;
  const picture = () => {
    if (data.kind === "transition")
      return <TransitionIcon resource={as(resource, data.item)} playing={playing} />;
    if (data.kind === "effect") {
      const Icon = isSoundEffect(data.item) ? SoundEffectIcon : EffectIcon;
      return <Icon resource={as(resource, data.item)} playing={playing} />;
    }
    return <FileQuestion size={24} aria-hidden />;
  };
  return (
    <div
      ref={watched}
      className={styles.picture}
      onPointerEnter={() => setPlaying(true)}
      onPointerLeave={() => setPlaying(false)}
    >
      {picture()}
    </div>
  );
}

const noSubscription = () => () => {};
const STILL: PlayerSnapshot = { playing: false, waiting: false, failed: false };
const still = () => STILL;

/**
 * What plays it. People and AI change its code and its parameters while its details show: it is as
 * it is now then, at the same moment of it, though not in the middle of playing.
 */
function usePlayerOf(item: ProjectItem): AuditionPlayer | undefined {
  const { audition } = useWorkbench();
  const { store } = useSession();
  const project = useProject(store);
  const { kind, id } = item;
  const playable = item.kind !== "asset" || item.asset.kind !== "image";
  const version = useMemo(
    () => (project && playable ? auditionVersion(project, { kind, id }) : ""),
    [project, playable, kind, id],
  );
  const open = () => (playable ? audition.open({ kind, id }) : undefined);
  const [made, setMade] = useState(() => ({ version, player: open() }));
  const { player } = made;
  const { playing, waiting } = useSyncExternalStore(
    player?.subscribe ?? noSubscription,
    player?.getSnapshot ?? still,
  );
  const outdated = made.version !== version && !playing && !waiting;
  useEffect(() => {
    if (!outdated) return;
    const next = open();
    if (player) next?.seek(player.seconds);
    setMade({ version, player: next });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `open` only reads what is here
  }, [outdated, version]);
  useEffect(() => () => player?.dispose(), [player]);
  return player;
}

/** A file, a scene or a sound of the project, to play right here, with what is marked of it. */
function OwnPicture({ item }: { readonly item: ProjectItem }) {
  const { media } = useWorkbench();
  const { t } = useTranslation();
  const { id } = item;
  const asset = item.kind === "asset" ? item.asset : undefined;
  const player = usePlayerOf(item);

  const progress = useMemo(
    (): Progress | undefined =>
      player && {
        subscribe: player.subscribeTime,
        share: () => player.seconds / player.plan.seconds,
      },
    [player],
  );
  const restored = useSyncExternalStore(media.subscribe, media.getRestored);
  const shape = player?.plan.picture ?? asset?.info;
  const ratio = shape?.width && shape.height ? shape.width / shape.height : 16 / 9;
  return (
    <div className={styles.player}>
      <div
        className={styles.picture}
        // In its own shape, though one that is very tall leaves room for the rest.
        style={{ aspectRatio: String(Math.max(ratio, 1)) }}
        onClick={() => player?.toggle()}
        title={player ? t("audition.play") : undefined}
      >
        <div className={styles.shape} style={{ aspectRatio: String(ratio) }}>
          {asset && (
            <AssetPicture key={restored} id={id} asset={asset} playing progress={progress} />
          )}
          {player?.plan.picture && <AuditionScreen player={player} />}
        </div>
      </div>
      {player && (
        <AuditionBar player={player} asset={asset?.info?.duration === undefined ? undefined : id} />
      )}
    </div>
  );
}

/** What it is found by, each to take away, and room to write more. */
function Tags({
  tags,
  onChange,
}: {
  readonly tags: readonly string[];
  readonly onChange: (tags: readonly string[]) => void;
}) {
  const { t } = useTranslation();
  const add = (field: HTMLInputElement) => {
    const more = parseTags(field.value);
    field.value = "";
    if (more.length > 0) onChange([...new Set([...tags, ...more])]);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const { currentTarget: field } = event;
    if (event.key === "Enter" || event.key === "," || event.key === "，" || event.key === "、") {
      event.preventDefault();
      add(field);
    } else if (event.key === "Backspace" && field.value === "" && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };
  return (
    <span className={styles.tags}>
      {tags.map((tag) => (
        <Chip key={tag} onRemove={() => onChange(tags.filter((each) => each !== tag))}>
          {tag}
        </Chip>
      ))}
      <input
        type="text"
        className={styles.tagField}
        aria-label={t("library.tags.add")}
        placeholder={t("library.tags.add")}
        onKeyDown={onKeyDown}
        onBlur={(event) => add(event.currentTarget)}
      />
    </span>
  );
}

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

/** How heavy a font is. Some files do not say, and then people do. */
function FontWeight({
  font,
  onChange,
}: {
  readonly font: NonNullable<Asset["font"]>;
  readonly onChange: (weight: number) => void;
}) {
  const { t } = useTranslation();
  const [from, to] = font.weight;
  if (from !== to) return `${from}–${to}`;
  if (builtInFont(font.family)) return from;
  const all = WEIGHTS.includes(from) ? WEIGHTS : [...WEIGHTS, from].toSorted((a, b) => a - b);
  return (
    <Select
      label={t("property.name.text.weight")}
      value={String(from)}
      options={all.map((weight) => ({ id: String(weight), label: String(weight) }))}
      onChange={(weight) => onChange(Number(weight))}
    />
  );
}

function Name({
  name,
  onChange,
}: {
  readonly name: string;
  readonly onChange: ((name: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  if (!onChange) return <h3 className={styles.name}>{name}</h3>;
  return (
    <input
      key={name}
      className={styles.nameField}
      defaultValue={name}
      aria-label={t("library.name")}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") event.currentTarget.value = name;
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const next = event.currentTarget.value.trim();
        if (next && next !== name) onChange(next);
        else event.currentTarget.value = name;
      }}
    />
  );
}

/** Asked of the file once it shows: a project does not know the codecs of its files. */
function useCodecs(item: ProjectItem | undefined): string | undefined {
  const { media } = useWorkbench();
  const [codecs, setCodecs] = useState<{ readonly of: string; readonly text: string }>();
  const id = item?.kind === "asset" ? item.id : undefined;
  // Another file under the same id is another answer.
  const of = item?.kind === "asset" ? `${item.id}/${item.asset.hash ?? ""}` : "";
  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    void media.codecsOf(id).then((found) => {
      if (current) setCodecs({ of, text: found.join(" · ") });
    });
    return () => {
      current = false;
    };
  }, [id, media, of]);
  return codecs?.of === of && codecs.text ? codecs.text : undefined;
}

function Uses({ resource }: { readonly resource: Resource<ResourceItem> }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  // Looking through every clip takes a while in a large project: once for each state of it.
  const uses = useMemo((): readonly ResourceUse[] => {
    if (!state) return [];
    if (resource.data.kind === "missing") return resource.data.missing.uses;
    const used = usedOf(resource.data);
    return used ? usesOf(state, used) : [];
  }, [state, resource]);
  const shownTimeline = workbench.timeline.model?.id;
  return (
    <section aria-label={t("library.uses.title")}>
      <h4 className={styles.heading}>
        {t("library.uses.title")}
        <span className={styles.quiet}>
          {uses.length > 0
            ? t("library.uses.count", { count: uses.length })
            : t("library.uses.none")}
        </span>
      </h4>
      {state && uses.length > 0 && (
        <ul className={styles.uses}>
          {uses.slice(0, USES_SHOWN).map((use, index) => {
            const elsewhere = use.timeline !== shownTimeline;
            const place = `${use.timeline}/${use.clip ?? use.track ?? ""}/${use.join ?? ""}/${use.edge ?? ""}/${use.effect ?? ""}`;
            return (
              <li key={`${place}/${use.version ?? ""}/${index}`}>
                <button
                  type="button"
                  disabled={elsewhere}
                  title={
                    elsewhere
                      ? t("library.uses.elsewhere", {
                          timeline: state.timelines[use.timeline]?.name ?? use.timeline,
                          ...plain,
                        })
                      : undefined
                  }
                  onClick={() => workbench.goToUse(use)}
                >
                  {labelOfUse(t, state, use)}
                </button>
              </li>
            );
          })}
          {uses.length > USES_SHOWN && (
            <li className={styles.quiet}>
              {t("library.uses.more", { count: uses.length - USES_SHOWN })}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/**
 * The details of a resource, in the properties: to play it, mark what to use of it and put that on
 * the timeline, what it is, and where it is used. What people did last was to choose it, see
 * `LibrarySnapshot.inspected`.
 */
export function ResourceInspector({ id }: { readonly id: string }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { byId } = useResourceCatalog();
  const actions = useResourceActions();
  const { place } = usePlacing();
  const { missingFiles, projectFolders } = workbench;
  const missing = useSyncExternalStore(missingFiles.subscribe, missingFiles.getSnapshot);
  const resource = byId.get(id);
  const item = resource?.data.kind === "project" ? resource.data.item : undefined;
  const codecs = useCodecs(item);
  if (!resource) {
    return (
      <p className={styles.gone} role="status">
        {t("library.gone")}
      </p>
    );
  }
  const { data } = resource;
  const asset = item?.kind === "asset" ? item.asset : undefined;
  const info = asset?.info;
  const fields: (readonly [string, ReactNode])[] = [
    [t("library.fields.type"), resourceTypeName(t, resource.type)],
    ...(resource.length === undefined
      ? []
      : [[t("library.fields.length"), lengthText(resource.length)] as const]),
    ...(info?.width && info.height
      ? [[t("library.fields.picture"), `${info.width} × ${info.height}`] as const]
      : []),
    ...(info?.fps ? [[t("library.fields.fps"), info.fps] as const] : []),
    ...(codecs ? [[t("library.fields.codec"), codecs] as const] : []),
    ...(asset?.size === undefined
      ? []
      : [[t("library.fields.size"), formatSize(asset.size)] as const]),
    ...(asset?.font
      ? [
          [
            t("property.name.text.weight"),
            <FontWeight
              key="weight"
              font={asset.font}
              onChange={(weight) => actions.setFontWeight(resource, weight)}
            />,
          ] as const,
        ]
      : []),
    ...(asset?.license ? [[t("library.fields.license"), asset.license] as const] : []),
    ...(asset?.credit ? [[t("library.fields.credit"), asset.credit] as const] : []),
    // In a project folder people find the file by it. In the browser it leads nowhere.
    ...(asset && projectFolders?.assets() ? [[t("library.fields.path"), asset.path] as const] : []),
  ];
  const problems: string[] = [];
  const file = item && missing.get(item.id);
  if (item?.kind === "asset" && file) {
    problems.push(
      projectFolders?.assets()
        ? t("library.missing.file", { path: file.path, ...plain })
        : t("library.missing.kept"),
    );
    if (file.hidden !== undefined)
      problems.push(t("library.missing.hidden", { name: file.hidden, ...plain }));
    if (file.found !== undefined)
      problems.push(t("library.missing.moved", { found: file.found, ...plain }));
  }
  if (data.kind === "missing") {
    const { missing: gone } = data;
    problems.push(
      gone.kind === "effect"
        ? describeMissingEffect(gone.why)
        : gone.kind === "transition"
          ? describeMissing(gone.why)
          : t(`library.missing.${gone.kind}`),
    );
  }
  // What the menu has besides what is right here already.
  const repairs = actions
    .menu([resource], () => {})
    .flat()
    .filter(({ id: action }) => ["usePlace", "refind", "swap", "replace"].includes(action));
  return (
    <div className={styles.inspector} role="region" aria-label={t("library.details")}>
      {item ? (
        // Another file is something else to play.
        <OwnPicture key={`${resource.id}/${asset?.hash ?? ""}/${asset?.path ?? ""}`} item={item} />
      ) : (
        <BuiltInPicture resource={resource} />
      )}
      <Name name={resource.name} onChange={item && ((name) => actions.rename(resource, name))} />
      {problems.map((problem) => (
        <p key={problem} className={styles.problem} role="note">
          {problem}
        </p>
      ))}
      {item && (
        <div className={styles.actions}>
          {canPlace(item) && (
            <Button
              kind="primary"
              onClick={() => place([resource])}
              title={t("library.place.marked")}
            >
              {t("library.place.here")}
            </Button>
          )}
          {item.kind !== "asset" && (
            <Button onClick={() => workbench.openResource(resource.id)}>
              {t("library.actions.code")}
            </Button>
          )}
          {repairs.map((action) => (
            <Button key={action.id} onClick={action.run}>
              {action.label}
            </Button>
          ))}
        </div>
      )}
      <dl className={styles.fields}>
        {fields.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {(item || resource.tags.length > 0) && (
          <div>
            <dt>{t("library.fields.tags")}</dt>
            <dd>
              {item ? (
                <Tags tags={resource.tags} onChange={(tags) => actions.setTags(resource, tags)} />
              ) : (
                resource.tags.join("、")
              )}
            </dd>
          </div>
        )}
      </dl>
      <Uses resource={resource} />
    </div>
  );
}
