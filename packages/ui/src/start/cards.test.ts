import type {
  FolderRecord,
  LocalFolder,
  ProjectGroup,
  ProjectMarks,
  ProjectSummary,
} from "@animaquill/host";
import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import zhCN from "../i18n/zh-CN.json" with { type: "json" };
import {
  cardActions,
  cardStatus,
  composeCards,
  coverColorOf,
  initialOf,
  NOTHING_ORGANIZED,
  shownGroups,
  type CardContext,
  type Organized,
  type ProjectCard,
} from "./cards.ts";
import { composeStartList } from "./start-list.ts";

/** What the cards of the start page say and offer. */

const i18n = createInstance();
await i18n.init({
  lng: "zh-CN",
  resources: { "zh-CN": { translation: zhCN } },
  interpolation: { escapeValue: false },
});
const t = i18n.t;

const folder = (id: string, name: string, openedAt = 5): FolderRecord => ({
  id,
  folder: { name: `dir-${id}` } as LocalFolder,
  project: `project-of-${id}`,
  name,
  openedAt,
});
const kept = (id: string, name: string, more: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id,
  name,
  updatedAt: 10,
  ...more,
});

const marks = (entries: Record<string, Omit<ProjectMarks, "at">>): Organized["marks"] =>
  new Map(Object.entries(entries).map(([key, value]) => [key, { ...value, at: 1 }]));
const group = (id: string, name: string, more: Partial<ProjectGroup> = {}): ProjectGroup => ({
  id,
  name,
  at: 1,
  ...more,
});

/** Two folders, one of them never read here, and two projects only in this browser. */
const EVERYTHING = composeStartList({
  records: [folder("f-intro", "课程片头", 50), folder("f-vlog", "旅行 Vlog", 20)],
  projects: [
    kept("f-intro", "课程片头", { folder: true, updatedAt: 45 }),
    kept("k-launch", "产品发布", { updatedAt: 60 }),
    kept("old", "旧项目", { updatedAt: 7 }),
  ],
});

const byName = (cards: readonly ProjectCard[], name: string) => {
  const card = cards.find((each) => each.name === name);
  if (!card) throw new Error(`no card ${name}`);
  return card;
};

const CONTEXT: CardContext = { folder: "ready", copies: 0 };

describe("the cards of the start page", () => {
  it("are one of each project, of the kind it is", () => {
    const cards = composeCards(EVERYTHING, NOTHING_ORGANIZED);
    expect(cards.map((card) => [card.id, card.name, card.kind])).toEqual([
      ["f-intro", "课程片头", "folder"],
      ["f-vlog", "旅行 Vlog", "folder"],
      ["k-launch", "产品发布", "browser"],
      ["old", "旧项目", "browser"],
    ]);
  });

  it("know when each was opened here, and when it changed", () => {
    const cards = composeCards(EVERYTHING, {
      marks: marks({
        "k-launch": { openedAt: 80 },
        "f-intro": { openedAt: 30 },
        "f-vlog": { openedAt: 25 },
      }),
      groups: [],
    });
    expect(cards.map((card) => [card.name, card.openedAt, card.updatedAt])).toEqual([
      // The later of what the folder and what this browser say.
      ["课程片头", 50, 45],
      ["旅行 Vlog", 25, undefined],
      ["产品发布", 80, 60],
      // From before this was noted: when it changed is what there is.
      ["旧项目", 7, 7],
    ]);
  });

  it("have the stars and the groups people gave them", () => {
    const cards = composeCards(EVERYTHING, {
      marks: marks({
        "f-intro": { starredAt: 3, group: "g-work" },
        "f-vlog": { starredAt: null },
        "k-launch": { group: "g-gone" },
        old: { starredAt: 9 },
      }),
      groups: [group("g-work", "工作"), group("g-gone", "删掉的", { deleted: true })],
    });
    expect(cards.map((card) => [card.name, card.starred, card.group])).toEqual([
      ["课程片头", true, "g-work"],
      ["旅行 Vlog", false, undefined],
      // A group that was taken away leads nowhere.
      ["产品发布", false, undefined],
      ["旧项目", true, undefined],
    ]);
  });

  it("show the groups by name, without those taken away", () => {
    expect(
      shownGroups([
        group("b", "频道"),
        group("a", "工作 10"),
        group("c", "工作 9"),
        group("d", "x", { deleted: true }),
      ]).map((each) => each.name),
    ).toEqual(["工作 9", "工作 10", "频道"]);
  });
});

describe("what a card says", () => {
  const cards = composeCards(EVERYTHING, NOTHING_ORGANIZED);
  const line = (name: string, folderStatus: Parameters<typeof cardStatus>[1] = "ready") =>
    cardStatus(byName(cards, name), folderStatus, t);

  it("says where each project is", () => {
    expect(cards.map((card) => cardStatus(card, "ready", t).text)).toEqual([
      "dir-f-intro",
      "dir-f-vlog",
      "只在浏览器里",
      "只在浏览器里",
    ]);
    expect(line("课程片头").hint).toContain("dir-f-intro");
  });

  it("stands out for a project only in this browser, with what to do", () => {
    expect(line("旧项目")).toMatchObject({
      tone: "warning",
      hint: expect.stringContaining("会丢"),
    });
  });

  it("says that a folder cannot be found", () => {
    expect(line("课程片头", "gone")).toMatchObject({ text: "找不到文件夹", tone: "warning" });
    expect(line("课程片头", "blocked")).toMatchObject({
      text: "浏览器不允许访问",
      tone: "warning",
    });
    // Asking for the folder again is how folders are after a restart of the browser.
    expect(line("课程片头", "ask")).toMatchObject({ text: "dir-f-intro", tone: "plain" });
  });
});

describe("what the menu of a card offers", () => {
  const cards = composeCards(EVERYTHING, NOTHING_ORGANIZED);
  const actions = (name: string, context: Partial<CardContext> = {}) =>
    cardActions(byName(cards, name), { ...CONTEXT, ...context });

  it("offers only what works now, by kind", () => {
    expect(actions("课程片头")).toEqual([
      ["open", "rename", "star", "moveToGroup"],
      ["openWithoutScenes"],
      ["removeFromList"],
    ]);
    expect(actions("课程片头", { copies: 1024 })).toEqual([
      ["open", "rename", "star", "moveToGroup"],
      ["releaseCopies", "openWithoutScenes"],
      ["removeFromList"],
    ]);
    expect(actions("旧项目")).toEqual([
      ["open", "rename", "star", "moveToGroup"],
      ["saveCopy", "openWithoutScenes"],
      ["delete"],
    ]);
  });

  it("offers to find a folder again, or to save it elsewhere, where it is gone", () => {
    expect(actions("课程片头", { folder: "gone" })).toEqual([
      ["open", "rename", "star", "moveToGroup"],
      ["findAgain", "saveElsewhere"],
      ["removeFromList"],
    ]);
    expect(actions("课程片头", { folder: "gone", copies: 1024 })[1]).toEqual([
      "findAgain",
      "saveElsewhere",
      "releaseCopies",
    ]);
  });

  it("offers a cover where this browser keeps them, and the way back from one people chose", () => {
    expect(actions("旧项目", { covers: true })[0]).toEqual([
      "open",
      "rename",
      "star",
      "moveToGroup",
      "setCover",
    ]);
    expect(actions("课程片头", { covers: true, coverChosen: true })[0]).toContain("autoCover");
  });

  it("offers to take the star away from a starred one", () => {
    const starred = composeCards(EVERYTHING, {
      marks: marks({ old: { starredAt: 1 } }),
      groups: [],
    });
    expect(cardActions(byName(starred, "旧项目"), CONTEXT)[0]).toEqual([
      "open",
      "rename",
      "unstar",
      "moveToGroup",
    ]);
  });
});

describe("a card without a cover", () => {
  it("has a color of its own, the same wherever it is listed, and the first letter of its name", () => {
    const cards = composeCards(EVERYTHING, NOTHING_ORGANIZED);
    const colors = cards.map(coverColorOf);
    expect(colors.every((color) => color >= 1 && color <= 8)).toBe(true);
    expect(cards.map(coverColorOf)).toEqual(colors);
    expect(new Set(colors).size).toBeGreaterThan(1);
    expect(initialOf(" vlog 第三集")).toBe("V");
    expect(initialOf("原子是什么")).toBe("原");
    expect(initialOf("")).toBe("?");
  });
});
