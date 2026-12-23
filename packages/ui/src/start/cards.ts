import type {
  FolderRecord,
  FolderStatus,
  ProjectGroup,
  ProjectMarks,
  ProjectSummary,
} from "@animaquill/host";
import type { TFunction } from "i18next";
import type { StartLists } from "./start-list.ts";

/**
 * The cards of the start page: every project once, as `StartList` found it, with how people
 * organised it, see `ProjectOrganizer`. What each card says and offers is worked out here, without
 * the DOM, so that tests read what people read.
 */

/** A folder on this computer, or a project that is only in this browser. */
export type CardKind = "folder" | "browser";

export interface ProjectCard {
  /** What this browser keeps it by: its address, its star, its group and its cover. */
  readonly id: string;
  readonly kind: CardKind;
  readonly name: string;
  /** Its folder, where it is one, see `FolderRecord`. */
  readonly record: FolderRecord | undefined;
  /** When it was last opened in this browser, or for one never opened, when it last changed. */
  readonly openedAt: number;
  /** When it last changed, as far as this browser knows. */
  readonly updatedAt: number | undefined;
  readonly starred: boolean;
  /** The id of its group, one that is there. */
  readonly group: string | undefined;
  /** What it says about itself, cut short, see `ProjectSummary.description`: shown on hovering. */
  readonly description: string | undefined;
}

export interface Organized {
  readonly marks: ReadonlyMap<string, ProjectMarks>;
  /** The groups there are, without those taken away. */
  readonly groups: readonly ProjectGroup[];
}

export const NOTHING_ORGANIZED: Organized = { marks: new Map(), groups: [] };

/** The groups people see: those not taken away, by name. */
export function shownGroups(groups: readonly ProjectGroup[]): ProjectGroup[] {
  return groups
    .filter((group) => group.deleted !== true)
    .toSorted((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
}

/** The cards of every project there is, in no particular order: views sort them. */
export function composeCards(lists: StartLists, organized: Organized): ProjectCard[] {
  const { marks } = organized;
  const groups = new Set(organized.groups.filter((group) => !group.deleted).map(({ id }) => id));
  const organizing = (key: string) => {
    const { starredAt, group } = marks.get(key) ?? {};
    return {
      starred: starredAt !== undefined && starredAt !== null,
      group: group !== undefined && group !== null && groups.has(group) ? group : undefined,
    };
  };
  return [
    ...lists.folders.map((row): ProjectCard => ({
      id: row.key,
      kind: "folder",
      name: row.name,
      record: row.record,
      ...organizing(row.key),
      openedAt: Math.max(row.openedAt, marks.get(row.key)?.openedAt ?? 0),
      updatedAt: row.updatedAt,
      description: row.description,
    })),
    ...lists.browser.map((summary: ProjectSummary): ProjectCard => ({
      id: summary.id,
      kind: "browser",
      name: summary.name,
      record: undefined,
      ...organizing(summary.id),
      openedAt: marks.get(summary.id)?.openedAt ?? summary.updatedAt,
      updatedAt: summary.updatedAt,
      description: summary.description,
    })),
  ];
}

// ---- what a card says

export interface CardStatus {
  /** The line under the name: the folder, or what is wrong with it. */
  readonly text: string;
  readonly tone: "plain" | "warning";
  /** What the line means and what people can do, for hovering. */
  readonly hint: string | undefined;
}

const plain = { interpolation: { escapeValue: false } } as const;

/**
 * The line of a card. `folder`: how its folder is, once that is known; looking can take a while,
 * as on a network.
 */
export function cardStatus(
  { record }: ProjectCard,
  folder: FolderStatus | undefined,
  t: TFunction,
): CardStatus {
  if (!record)
    return { text: t("start.mark.onlyHere"), tone: "warning", hint: t("start.hint.onlyHere") };
  if (folder === "gone" || folder === "blocked")
    return { text: t(`folder.recentStatus.${folder}`), tone: "warning", hint: undefined };
  return {
    text: record.folder.name,
    tone: "plain",
    hint: t("folder.folderLabel", { folder: record.folder.name, ...plain }),
  };
}

// ---- what a card offers

export type CardAction =
  | "open"
  /** ...without running any scene, for one that takes the page down. */
  | "openWithoutScenes"
  | "rename"
  | "star"
  | "unstar"
  | "moveToGroup"
  /** People choose a picture as the cover, see start/cover-choice.ts. */
  | "setCover"
  /** Back to the cover the editor makes. */
  | "autoCover"
  | "findAgain"
  | "saveElsewhere"
  | "releaseCopies"
  | "removeFromList"
  /** Into a folder on this computer, see `ProjectFolders.moveToFolder`. */
  | "moveToFolder"
  | "saveCopy"
  | "delete";

export interface CardContext {
  /** How its folder is, where it has one and that is known. */
  readonly folder: FolderStatus | undefined;
  /** Bytes of copies of its files that this browser keeps and can let go of, see `releaseCopies`. */
  readonly copies: number;
  /** This browser can write folders: a project that is only in it can go into one. */
  readonly folders?: boolean;
  /** This browser keeps covers, see `Host.covers`: people can choose one. */
  readonly covers?: boolean;
  /** People chose the cover the card shows, see `ProjectCover.chosen`. */
  readonly coverChosen?: boolean;
}

/**
 * What the menu of a card offers, in groups: only what works now. What every card has first, then
 * what is of its kind.
 */
export function cardActions(card: ProjectCard, context: CardContext): CardAction[][] {
  const when = (isThere: boolean, ...actions: CardAction[]): CardAction[] =>
    isThere ? actions : [];
  const common: CardAction[] = [
    "open",
    "rename",
    card.starred ? "unstar" : "star",
    "moveToGroup",
    ...when(context.covers === true, "setCover"),
    ...when(context.covers === true && context.coverChosen === true, "autoCover"),
  ];
  if (card.kind === "browser")
    return [
      common,
      [...when(context.folders === true, "moveToFolder"), "saveCopy", "openWithoutScenes"],
      ["delete"],
    ];
  const isGone = context.folder === "gone" || context.folder === "blocked";
  return [
    common,
    [
      ...when(isGone, "findAgain", "saveElsewhere"),
      ...when(context.copies > 0, "releaseCopies"),
      ...when(!isGone, "openWithoutScenes"),
    ],
    ["removeFromList" as const],
  ].filter((group) => group.length > 0);
}

/** Menu items that take something away, which show as such. */
export const DANGEROUS: ReadonlySet<CardAction> = new Set(["delete"]);

// ---- what a card looks like without a cover

/** How many colors there are for a project without a cover, see `--aq-cover-1` and on. */
export const COVER_COLORS = 8;

/**
 * Which color a project without a cover gets, 1 to `COVER_COLORS`: always the same one for it,
 * wherever it is listed.
 */
export function coverColorOf({ id }: ProjectCard): number {
  // FNV-1a: cheap, and the same in every browser.
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % COVER_COLORS) + 1;
}

/** The first letter of its name, for the picture of a project without a cover. */
export function initialOf(name: string): string {
  const [first] = [...name.trim()];
  return first === undefined ? "?" : first.toLocaleUpperCase("zh-CN");
}
