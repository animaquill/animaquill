import type { FolderRecord, LocalFolder, ProjectSummary } from "@animaquill/host";
import { describe, expect, it, vi } from "vitest";
import { StartList, composeStartList, type StartInput } from "./start-list.ts";

/** What the start page lists: every project once. */

const folder = (id: string, name: string, openedAt = 1): FolderRecord => ({
  id,
  folder: { name: `文件夹 ${id}` } as LocalFolder,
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

/** The names of the projects, as each list has them. */
const read = (lists: ReturnType<typeof composeStartList>) => ({
  folders: lists.folders.map((row) => row.name),
  browser: lists.browser.map((project) => project.name),
});

const compose = (more: Partial<StartInput>) =>
  composeStartList({ records: [], projects: [], ...more });

describe("the lists of the start page", () => {
  it("shows every project once: a folder, or one of the browser", () => {
    const lists = compose({
      records: [folder("f1", "原子是什么", 3), folder("f2", "产品介绍", 2)],
      projects: [
        // The logs of the folders are in the browser too, and are no projects of it.
        kept("f1", "原子是什么", { folder: true, updatedAt: 45 }),
        kept("f2", "产品介绍", { folder: true }),
        kept("old", "旧项目"),
      ],
    });
    expect(read(lists)).toEqual({ folders: ["原子是什么", "产品介绍"], browser: ["旧项目"] });
    expect(lists.folders[0]).toMatchObject({
      key: "f1",
      folder: "文件夹 f1",
      openedAt: 3,
      updatedAt: 45,
    });
  });

  it("lists the log of a folder it knows as that folder, also where the log does not say so", () => {
    const lists = compose({ records: [folder("f1", "原子")], projects: [kept("f1", "原子")] });
    expect(read(lists)).toEqual({ folders: ["原子"], browser: [] });
    // One that went off the list of folders is no project of the browser either.
    expect(read(compose({ projects: [kept("f2", "移走的", { folder: true })] })).browser).toEqual(
      [],
    );
  });

  it("says what each project says about itself, as noted here", () => {
    const lists = compose({
      records: [folder("f1", "文件夹的"), folder("f2", "没有说明的")],
      projects: [
        kept("f1", "文件夹的", { folder: true, description: "本机记下的" }),
        kept("b1", "浏览器里的", { description: "浏览器里记下的" }),
      ],
    });
    expect(lists.folders.map((row) => [row.name, row.description])).toEqual([
      ["文件夹的", "本机记下的"],
      ["没有说明的", undefined],
    ]);
    expect(lists.browser.map((summary) => summary.description)).toEqual(["浏览器里记下的"]);
  });

  it("shows no project of the browser where the folders cannot be told from them", () => {
    const lists = compose({
      records: undefined,
      projects: [kept("f1", "其实是文件夹"), kept("p2", "浏览器里的")],
    });
    expect(read(lists)).toEqual({ folders: [], browser: [] });
  });
});

describe("StartList", () => {
  it("reads what this browser has, and says so once it did", async () => {
    const list = new StartList({
      projects: { list: async () => [kept("f1", "原子", { folder: true }), kept("b", "旧项目")] },
      records: { list: async () => [folder("f1", "原子")] },
    });
    expect(list.getSnapshot()).toMatchObject({ loading: true, failed: false });
    await list.refresh();
    expect(list.getSnapshot()).toMatchObject({ loading: false, failed: false });
    expect(read(list.getSnapshot())).toEqual({ folders: ["原子"], browser: ["旧项目"] });
  });

  it("lists the projects of a browser that cannot write folders", async () => {
    const list = new StartList({ projects: { list: async () => [kept("b", "浏览器里的")] } });
    await list.refresh();
    expect(read(list.getSnapshot())).toEqual({ folders: [], browser: ["浏览器里的"] });
    expect(list.getSnapshot().failed).toBe(false);
  });

  it("says that something could not be read, rather than that there is nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const blocked = async () => {
      throw new Error("blocked");
    };
    const list = new StartList({ projects: { list: blocked }, records: { list: blocked } });
    await list.refresh();
    expect(list.getSnapshot()).toEqual({ loading: false, failed: true, folders: [], browser: [] });
    const half = new StartList({
      projects: { list: blocked },
      records: { list: async () => [folder("f1", "原子")] },
    });
    await half.refresh();
    expect(read(half.getSnapshot()).folders).toEqual(["原子"]);
    expect(half.getSnapshot().failed).toBe(true);
    warn.mockRestore();
  });

  it("only counts the last time it was asked to read everything", async () => {
    let arrive = () => {};
    let hold: Promise<void> | undefined = new Promise((resolve) => (arrive = resolve));
    let records = [folder("f1", "原子是什么")];
    const list = new StartList({
      projects: { list: async () => [] },
      records: {
        list: async () => {
          const now = records;
          await hold;
          return now;
        },
      },
    });
    const first = list.refresh();
    // People made a project meanwhile, and the page asks again.
    hold = undefined;
    records = [folder("f2", "新项目", 9), ...records];
    await list.refresh();
    arrive();
    await first;
    expect(read(list.getSnapshot()).folders).toEqual(["新项目", "原子是什么"]);
  });
});
