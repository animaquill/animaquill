import {
  type FolderStatus,
  type ProjectGroup,
  type ProjectMarks,
  type ProjectSummary,
} from "@animaquill/host";
import type { TFunction } from "i18next";
import { httpsLink } from "../app/links.ts";
import { placedT } from "../i18n/i18n.ts";
import { agoText } from "../app/start-view.ts";
import { githubAbout, githubOfListed } from "../cloud/github-status.ts";
import { fileNameOf, moveLine } from "../cloud/move-text.ts";
import type { MoveSummary } from "../cloud/moves-overview.ts";
import { unusableLine, unusableWays } from "../cloud/unusable.ts";
import {
  markHint,
  type CloudMark,
  type CloudRow,
  type LocalRow,
  type StartLists,
} from "../cloud/start-list.ts";

/**
 * The cards of the start page, see the design of the start page (docs/design/start-and-cloud.md of
 * AnimaQuill Cloud), 6.3: every project once, as `StartList` found it, with how people organised
 * it, see `ProjectOrganizer`. What each card says and offers is worked out here, without the DOM,
 * so that tests read what people read.
 */

export type CardKind =
  /** A folder on this computer: a project of the offline mode. */
  | "local"
  /** A project of the platform with a copy in this browser: online. */
  | "cloudHere"
  /** A project of the platform that this browser has nothing of: online. */
  | "cloudRemote"
  /**
   * Only in this browser, with no folder and no platform: offline where the browser cannot write
   * folders, or one that the platform took away with changes that did not get there.
   */
  | "onlyHere";

const CLOUD_KINDS: ReadonlySet<CardKind> = new Set(["cloudHere", "cloudRemote"]);

export const isCloudKind = (kind: CardKind): boolean => CLOUD_KINDS.has(kind);

/** Where the star and the group of a project of the platform are kept, see `ProjectMarks`. */
export const cloudMarksKey = (project: string): string => `cloud:${project}`;

export interface ProjectCard {
  /** One card per project: the key this browser keeps it by, or `cloud:` and its id on the platform. */
  readonly id: string;
  readonly kind: CardKind;
  readonly name: string;
  /** What this browser keeps it by, see `CloudLink.key`: what its address says. */
  readonly key: string | undefined;
  /** Its id on the platform. */
  readonly project: string | undefined;
  /**
   * Where its star and its group are kept, see `ProjectMarks`. Undefined: it cannot be organised,
   * as a project of another account.
   */
  readonly marksKey: string | undefined;
  /** When it was last opened in this browser. Undefined: never, as far as this browser knows. */
  readonly openedAt: number | undefined;
  /** When it last changed, as far as anything here says. */
  readonly updatedAt: number | undefined;
  readonly starred: boolean;
  /** The id of its group, one that is there. */
  readonly group: string | undefined;
  /** Whose project of the platform it is, see `ProjectMarks.account`, where that is known. */
  readonly owner: string | undefined;
  /**
   * How long its main timeline is, in milliseconds, as the platform's list says: the cover kept in
   * this browser can say otherwise, see `StartCovers`.
   */
  readonly durationMs: number | undefined;
  /**
   * Its cover on the platform, as the list says, see `CloudProjectSummary.cover`: null where the
   * list says it has none, undefined where the list does not say.
   */
  readonly cover:
    { readonly etag: string; readonly at: number; readonly chosen?: true } | null | undefined;
  /** What it says about itself, cut short, see `ProjectSummary.description`: shown on hovering. */
  readonly description: string | undefined;
  /** What it came from. */
  readonly source:
    | { readonly kind: "local"; readonly row: LocalRow }
    | { readonly kind: "cloud"; readonly row: CloudRow }
    | {
        readonly kind: "browser";
        readonly summary: ProjectSummary;
        /** It is known to be only here, see `StartLists.browserKnown`. */
        readonly known: boolean;
      };
}

export interface Organized {
  readonly marks: ReadonlyMap<string, ProjectMarks>;
  /** The groups there are, without those taken away. */
  readonly groups: readonly ProjectGroup[];
}

export const NOTHING_ORGANIZED: Organized = { marks: new Map(), groups: [] };

/** Where a star or a group of a card is kept, see `StartOrganizer.star`. */
export interface MarksTarget {
  readonly key: string;
}

/** Where the star and the group of a card go, or undefined where it cannot be organised. */
export function marksTargetOf(card: ProjectCard): MarksTarget | undefined {
  return card.marksKey === undefined ? undefined : { key: card.marksKey };
}

/** The groups people see: those not taken away, by name. */
export function shownGroups(groups: readonly ProjectGroup[]): ProjectGroup[] {
  return groups
    .filter((group) => group.deleted !== true)
    .toSorted((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
}

const latest = (...times: (number | undefined)[]): number | undefined => {
  const known = times.filter((at): at is number => at !== undefined);
  return known.length > 0 ? Math.max(...known) : undefined;
};

/** The cards of every project there is, in no particular order: views sort them. */
export function composeCards(lists: StartLists, organized: Organized): ProjectCard[] {
  const { marks } = organized;
  const groups = new Set(organized.groups.filter((group) => !group.deleted).map(({ id }) => id));
  /**
   * The star and the group: kept by the project on the backend online, by what this browser keeps
   * it by offline (docs/design/online-offline.md of AnimaQuill Cloud, 2.1).
   */
  const organizing = (
    key: string | undefined,
    project: string | undefined,
    mark: CloudMark | undefined,
    owner: string | undefined,
  ) => {
    if (mark?.kind === "otherAccount") {
      return { marksKey: undefined, starred: false, group: undefined, owner: undefined };
    }
    const kept: ProjectMarks | undefined =
      project === undefined
        ? key === undefined
          ? undefined
          : marks.get(key)
        : marks.get(cloudMarksKey(project));
    const starredAt = kept?.starredAt;
    const group = kept?.group;
    return {
      marksKey: project === undefined ? key : cloudMarksKey(project),
      starred: starredAt !== undefined && starredAt !== null,
      group: group !== undefined && group !== null && groups.has(group) ? group : undefined,
      owner: project === undefined ? undefined : owner,
    };
  };
  const openedOf = (key: string | undefined) =>
    key === undefined ? undefined : marks.get(key)?.openedAt;

  const local = lists.local.map((row): ProjectCard => ({
    id: row.key,
    kind: "local",
    name: row.name,
    key: row.key,
    project: undefined,
    ...organizing(row.key, undefined, undefined, undefined),
    openedAt: latest(row.openedAt, openedOf(row.key)),
    updatedAt: row.updatedAt,
    durationMs: undefined,
    cover: undefined,
    description: row.description,
    source: { kind: "local", row },
  }));
  const cloud = lists.cloud.map((row): ProjectCard => {
    const here = row.key !== undefined;
    return {
      id: row.key ?? cloudMarksKey(row.project),
      kind: here ? "cloudHere" : "cloudRemote",
      name: row.name,
      key: row.key,
      project: row.project,
      ...organizing(row.key, row.project, row.mark, row.owner),
      // When the person last opened it, on any computer, as the backend says (2.1).
      openedAt: marks.get(cloudMarksKey(row.project))?.openedAt,
      updatedAt: row.updatedAt,
      durationMs: row.durationMs,
      cover: row.cover,
      description: row.description,
      source: { kind: "cloud", row },
    };
  });
  const browser = lists.browser.map((summary): ProjectCard => ({
    id: summary.id,
    kind: "onlyHere",
    name: summary.name,
    key: summary.id,
    project: undefined,
    ...organizing(summary.id, undefined, undefined, undefined),
    openedAt: openedOf(summary.id) ?? summary.updatedAt,
    updatedAt: summary.updatedAt,
    durationMs: undefined,
    cover: undefined,
    description: summary.description,
    source: { kind: "browser", summary, known: lists.browserKnown },
  }));
  return [...local, ...cloud, ...browser];
}

// ---- what a card says

/** "busy": something people did is on its way, as a new name to the platform. */
export type StatusTone = "plain" | "warning" | "busy";

/**
 * Where a project is, for the small sign before its line in the offline mode: a folder of this
 * computer, or only this browser. Online every project is of the platform, and has no sign.
 */
export type CardPlace = "cloud" | "folder" | "browser";

export interface CardStatus {
  /** Where it is, for the small sign before the line. */
  readonly place: CardPlace;
  /** The line under the name, such as the folder, or the repository. */
  readonly text: string;
  readonly tone: StatusTone;
  /** It stands out more than a warning: saving into GitHub went wrong. */
  readonly alert?: true;
  /** What the line means and what people can do, for hovering. */
  readonly hint: string | undefined;
  /**
   * It is being moved to GitHub, see `cardMoveStatus`: how far, from 0 to 100, and whether it
   * goes, is paused, waits for people or stopped.
   */
  readonly move?: {
    readonly percent: number;
    readonly state: "going" | "queued" | "paused" | "waits" | "stopped";
  };
}

const DAY = 24 * 60 * 60_000;

/** "上次打开：9 天前", by when a window that edits it last connected on any computer. */
const openedLine = (at: number | undefined, now: number, t: TFunction): string | undefined =>
  at === undefined
    ? undefined
    : t("start.info.opened", {
        when:
          now - at >= DAY
            ? t("start.ago.days", { count: Math.floor((now - at) / DAY) })
            : agoText(at, now, t),
        ...plain,
      });

/** The hint of a line, with when it was last opened, where the platform says. */
const withOpened = (status: CardStatus, at: number | undefined, now: number, t: TFunction) => {
  const opened = openedLine(at, now, t);
  if (opened === undefined) return status;
  return { ...status, hint: status.hint === undefined ? opened : `${status.hint}\n${opened}` };
};

const plain = { interpolation: { escapeValue: false } } as const;

/** What a project of the platform needs people to do, on the line in place of where it is. */
function cloudTrouble(
  mark: CloudMark,
  { pending, needsSignIn }: { readonly pending: boolean; readonly needsSignIn: boolean },
  t: TFunction,
): string | undefined {
  switch (mark.kind) {
    case "attention":
      return t("start.status.attention");
    case "noRepository":
      return t("start.status.noRepository");
    case "otherAccount":
      return t("start.status.otherAccount");
    default:
      if (needsSignIn) return t("start.status.afterSignIn");
      return pending ? t("start.status.pending") : undefined;
  }
}

/** What the platform says of a card of one of its projects, see `CloudRow`, or undefined. */
const platformOf = (card: ProjectCard): CloudRow | undefined =>
  card.source.kind === "cloud" ? card.source.row : undefined;

/**
 * `t` in the words of the repository of the project of a card (`placedT`): "本机仓库" for one of the
 * server's own, GitHub's for one there, whatever other projects are saved to.
 */
export const cardT = (card: ProjectCard, t: TFunction): TFunction =>
  placedT(t, cardRepositoryPlace(card));

/** Which repository the project of a card is saved to, where it has one. */
export const cardRepositoryKind = (card: ProjectCard): "local" | "github" | undefined => {
  const repository = platformOf(card)?.repository;
  return repository === undefined ? undefined : (repository.place ?? "github");
};

/** Where the repository of the project of a card is: "local" for one of the server's own. */
export const cardRepositoryPlace = (card: ProjectCard): "local" | undefined =>
  platformOf(card)?.repository?.place;

/** What a repository is called on a card: its name on GitHub; one of the server's own has none. */
const repositoryName = (row: CloudRow, t: TFunction): string =>
  row.repository?.place === "local"
    ? t("start.place.localRepository")
    : (row.repository?.fullName ?? t("start.place.noRepository"));

/**
 * Whether the repository of the project of a card cannot be used, and so the project cannot be
 * edited, see the design, 5.1: the card opens no project then, and says why and what helps.
 */
export function isUnusable(card: ProjectCard): boolean {
  return platformOf(card)?.unusable !== undefined;
}

/**
 * The line of a card. `folder`: how its folder is, once that is known; looking can take a while,
 * as on a network. `now`: for how many days the platform keeps a project that cannot be edited.
 */
export function cardStatus(
  card: ProjectCard,
  folder: FolderStatus | undefined,
  t: TFunction,
  now = Date.now(),
): CardStatus {
  return withOpened(lineOf(card, folder, t, now), platformOf(card)?.archive?.openedAt, now, t);
}

/**
 * The line of a card whose project is being moved to GitHub (`MoveSummary`, as the start page
 * follows every move): how far, or that it is paused or stopped and why, on hovering, as the
 * status bar of the project says it. Undefined for any other.
 */
export function cardMoveStatus(
  card: ProjectCard,
  move: MoveSummary | undefined,
  t: TFunction,
  now = Date.now(),
): CardStatus | undefined {
  if (!move || card.source.kind !== "cloud" || platformOf(card)?.unusable) return undefined;
  // Waiting its turn: one moves at a time.
  if (move.queued !== undefined)
    return {
      place: "cloud",
      text:
        move.queued > 0 ? t("move.card.queued", { count: move.queued }) : t("move.card.queuedNext"),
      tone: "plain",
      hint: t("move.card.queuedHint"),
      move: { percent: 0, state: "queued" },
    };
  const line = moveLine(
    {
      phase: move.phase,
      ...(move.percent !== undefined && { percent: move.percent }),
      ...(move.reason !== undefined && { reason: move.reason }),
      ...(move.target !== undefined && { target: { fullName: move.target, url: "" } }),
    },
    { now, file: (file) => ({ name: fileNameOf(file) }) },
    t,
  );
  if (!line) return undefined;
  const state =
    move.phase === "stopped"
      ? "stopped"
      : move.phase === "paused"
        ? "paused"
        : line.attention
          ? "waits"
          : "going";
  return {
    place: "cloud",
    text: line.bar,
    tone: line.attention ? "warning" : "plain",
    hint: [line.text, ...line.notes].join("\n"),
    move: { percent: line.percent, state },
  };
}

function lineOf(
  card: ProjectCard,
  folder: FolderStatus | undefined,
  t: TFunction,
  now: number,
): CardStatus {
  const { source } = card;
  if (source.kind === "browser") {
    return source.known
      ? {
          place: "browser",
          text: t("start.mark.onlyHere"),
          tone: "warning",
          hint: t("start.hint.onlyHere"),
        }
      : { place: "browser", text: t("start.status.inBrowser"), tone: "plain", hint: undefined };
  }
  if (source.kind === "local") {
    const { row } = source;
    return folder === "gone" || folder === "blocked"
      ? {
          place: "folder",
          text: t(`folder.recentStatus.${folder}`),
          tone: "warning",
          hint: undefined,
        }
      : {
          place: "folder",
          text: row.folder,
          tone: "plain",
          hint: t("folder.folderLabel", { folder: row.folder, ...plain }),
        };
  }
  // What says most: a project that cannot be edited, then one that cannot get into its repository.
  // Changes on their way there say so, as nothing to do. All of it of where its repository is.
  const { row } = source;
  t = cardT(card, t);
  if (row.unusable) {
    return {
      place: "cloud",
      text: unusableLine(row.unusable, now, t),
      tone: "warning",
      hint: t("start.hint.unusable"),
    };
  }
  const github = row.archive && githubOfListed(row.archive, now, t);
  if (github?.kind === "error" && github.cause !== "noRepository") {
    return {
      place: "cloud",
      text: t("start.status.githubFailed"),
      tone: "warning",
      alert: true,
      hint: githubAbout(github, t),
    };
  }
  const githubWord = github?.kind === "pending" ? t("start.status.githubPending") : undefined;
  const trouble =
    cloudTrouble(row.mark, row, t) ??
    (row.copyFailed === true ? t("start.status.restoreFailed") : undefined);
  // Nothing to say: its repository, which is where it is.
  const quiet =
    row.copy === "restoring"
      ? t("cloud.open.restoring")
      : row.copy !== "live"
        ? t("start.status.fromGitHub")
        : repositoryName(row, t);
  return {
    place: "cloud",
    text: trouble ?? githubWord ?? quiet,
    tone: trouble === undefined ? "plain" : "warning",
    hint:
      markHint(row.mark, t) ??
      (githubWord !== undefined && github ? githubAbout(github, t) : undefined) ??
      // Coming back from GitHub, and why, on hovering: the line is too short for it.
      (row.copy === "restoring" && trouble === undefined
        ? t(row.released === true ? "cloud.open.restoringReleased" : "cloud.open.restoring")
        : row.key === undefined
          ? t("start.status.notHere")
          : undefined),
  };
}

/** Where a project is, for the column of the list: its repository, or its folder. */
export function cardPlace(card: ProjectCard, t: TFunction): string {
  const { source } = card;
  if (source.kind === "browser") return t("start.place.browser");
  if (source.kind === "local")
    return t("start.place.local", { folder: source.row.folder, ...plain });
  return repositoryName(source.row, t);
}

// ---- what a card offers

export type CardAction =
  | "open"
  | "rename"
  | "star"
  | "unstar"
  | "moveToGroup"
  | "openOnGitHub"
  | "deleteCloud"
  /** A copy into a folder, once, see `Workbench.saveToFolder`. */
  | "saveToFolder"
  /** Asks GitHub again about a repository that cannot be used. */
  | "recheck"
  | "reauthorize"
  | "reinstall"
  | "restoreApp"
  | "switchRepository"
  | "findAgain"
  | "saveElsewhere"
  | "releaseCopies"
  | "removeFromList"
  | "saveCopy"
  | "delete"
  /** People choose a picture as the cover, see start/cover-choice.ts. */
  | "setCover"
  /** Back to the cover the editor makes. */
  | "autoCover"
  /** Lets go of its working copy on the platform, to have room there, see `Workbench.releasePlatform`. */
  | "releasePlatform"
  /** Its repository of the server's own to GitHub, see `Workbench.moveToGitHub`. */
  | "moveToGitHub"
  /** ...and how that goes, once it is on its way: the project open, with its panel. */
  | "showMove";

export interface CardContext {
  /** The server moves repositories of its own to GitHub, see `CloudProjects.serverHasGitHub`. */
  readonly moves?: boolean;
  /** How its folder is, where it has one and that is known. */
  readonly folder: FolderStatus | undefined;
  /** Bytes of copies of its files that this browser keeps and can let go of, see `releaseCopies`. */
  readonly copies: number;
  /** This browser keeps covers, see `Host.covers`: people can choose one. */
  readonly covers?: boolean;
  /** People chose the cover the card shows, see `ProjectCover.chosen`. */
  readonly coverChosen?: boolean;
  /**
   * Projects of the platform are renamed there, see `OnlineNames`: also one that this browser has
   * nothing of.
   */
  readonly renamesOnline?: boolean;
  /**
   * Its working copy on the platform is one people may let go of to have room there: of their own,
   * where what they keep there is limited, and the copy is there (`PlatformSpace`).
   */
  readonly releasable?: boolean;
}

/** Where "在 GitHub 上打开" goes: only an https address. */
export function gitHubAddress(card: ProjectCard): string | undefined {
  const { source } = card;
  return source.kind === "cloud" ? httpsLink(source.row.repository?.url) : undefined;
}

/**
 * What the menu of a card offers, in groups: only what works now, see the design, 6.3. What every
 * card has first, then what is of its kind.
 */
export function cardActions(card: ProjectCard, context: CardContext): CardAction[][] {
  // Only a folder has a status, and copies of files people brought in.
  const isFolder = card.source.kind === "local";
  const folder = isFolder ? context.folder : undefined;
  const copies = isFolder ? context.copies : 0;
  const isGone = folder === "gone" || folder === "blocked";
  const when = (isThere: boolean, ...actions: CardAction[]): CardAction[] =>
    isThere ? actions : [];
  const github = when(gitHubAddress(card) !== undefined, "openOnGitHub");
  const platform = platformOf(card);
  const deletable = [
    ...when(
      context.releasable === true && platform?.copy === "live" && platform.unusable === undefined,
      "releasePlatform",
    ),
    ...when(platform?.deletable === true, "deleteCloud"),
  ];
  const unusable = platform?.unusable;
  // What the platform has of it to copy, or what this browser has: not once both are gone.
  const hasContent = platform?.copy === "live" || card.key !== undefined;
  const savable = when(platform !== undefined && hasContent, "saveToFolder");
  // A repository of the server's own goes to GitHub where the server has GitHub: the way to it,
  // or how it goes once it is on its way. What keeps it back the dialog says.
  const repository = platform?.repository;
  const movable: CardAction[] =
    context.moves === true && repository?.place === "local" && platform?.copy === "live"
      ? [repository.moving ? "showMove" : "moveToGitHub"]
      : [];
  const common: CardAction[] = [
    "open",
    // One that this browser has nothing of changes on the platform only, where that renames. One
    // that cannot be edited cannot be renamed either.
    ...when((card.kind !== "cloudRemote" || context.renamesOnline === true) && !unusable, "rename"),
    ...when(card.marksKey !== undefined, card.starred ? "unstar" : "star", "moveToGroup"),
    // Not of one that cannot be edited, nor of another account's. Who of the people editing a
    // project together may choose its cover is for when projects are edited together.
    ...when(context.covers === true && !unusable && card.marksKey !== undefined, "setCover"),
    ...when(
      context.covers === true &&
        context.coverChosen === true &&
        !unusable &&
        card.marksKey !== undefined,
      "autoCover",
    ),
  ];
  const folderGone = when(isGone, "findAgain", "saveElsewhere");
  const kept = when(copies > 0, "releaseCopies");
  const groups = (): CardAction[][] => {
    if (unusable && platform) {
      // Why it cannot be edited and what helps, see the design, 5.1.
      const ways: CardAction[] = unusableWays(unusable, {
        hasContent: platform.copy === "live",
      });
      return [common, [...savable, ...ways, ...github], deletable];
    }
    switch (card.kind) {
      case "local":
        return [common, [...folderGone, ...kept], ["removeFromList"]];
      case "cloudHere":
        return [common, [...savable, ...movable, ...github], deletable];
      case "cloudRemote":
        return [common, [...savable, ...movable, ...github], deletable];
      case "onlyHere":
        return [common, ["saveCopy"], ["delete"]];
    }
  };
  return groups().filter((group) => group.length > 0);
}

/**
 * What the dialog of a card whose project cannot be edited offers, see `isUnusable`: the ways out
 * of its menu, deleting it last.
 */
export function unusableChoices(card: ProjectCard, context: CardContext): CardAction[] {
  const [, ways = [], last = []] = cardActions(card, context);
  return [
    ...ways.filter((action) => action !== "openOnGitHub"),
    ...last.filter((action) => action === "deleteCloud"),
  ];
}

/** Menu items that take something away, which show as such. */
export const DANGEROUS: ReadonlySet<CardAction> = new Set(["deleteCloud", "delete"]);

// ---- what a card looks like without a cover

/** How many colors there are for a project without a cover, see `--aq-cover-1` and on. */
export const COVER_COLORS = 8;

/**
 * Which color a project without a cover gets, 1 to `COVER_COLORS`: always the same one for it,
 * wherever it is listed, by its id on the platform or what this browser keeps it by.
 */
export function coverColorOf(card: ProjectCard): number {
  const of = card.project ?? card.id;
  // FNV-1a: cheap, and the same in every browser.
  let hash = 0x811c9dc5;
  for (let index = 0; index < of.length; index += 1) {
    hash ^= of.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % COVER_COLORS) + 1;
}

/** The first letter of its name, for the picture of a project without a cover. */
export function initialOf(name: string): string {
  const [first] = [...name.trim()];
  return first === undefined ? "?" : first.toLocaleUpperCase("zh-CN");
}
