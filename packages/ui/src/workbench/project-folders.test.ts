/**
 * Projects that are folders, as people go through the workbench: new, open, dropped, opened again
 * after a reload, let in again, found again, changed outside, and left for another project.
 */
import { MemoryDisk } from "@animaquill/host/memory";
import { MANIFEST_FILE } from "@animaquill/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editOnDisk, fixture, putProject, textOn } from "../folder/folder-support.ts";
import {
  answer,
  fillNew,
  browserOf,
  closeWindows,
  folderOf,
  intoFolder,
  manifestOn,
  nameOf,
  notices,
  openAt,
  windowOf,
  written,
} from "./folder-windows.ts";
import type { Workbench } from "./workbench.ts";

afterEach(closeWindows);

/** What people fill in to make a project, once the dialog is open. */
async function draftOf(workbench: Workbench) {
  await vi.waitFor(() => expect(workbench.dialogs.getSnapshot()?.kind).toBe("newProject"));
  const shown = workbench.dialogs.getSnapshot();
  if (shown?.kind !== "newProject") throw new Error("No dialog that makes a project");
  return shown.draft;
}

/** The word on why it cannot go there takes the place of that dialog, and people have read it. */
async function readNotice(workbench: Workbench) {
  await vi.waitFor(() => expect(workbench.dialogs.getSnapshot()?.kind).toBe("confirm"));
  return answer(workbench, true);
}

describe("a new project", () => {
  it("goes into a folder of its own in the place people choose, and gets all of it", async () => {
    const browser = browserOf();
    browser.disk.write("文档/README.md", "# 说明");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档");
    const creating = workbench.newProject();
    await fillNew(workbench, "我的片子");
    await creating;
    await vi.waitFor(() => expect(nameOf(workbench)).toBe("我的片子"));
    await written(workbench);
    expect(manifestOn(browser.disk, "文档/我的片子")).toMatchObject({ name: "我的片子" });
    expect(browser.disk.text("文档/README.md")).toBe("# 说明");
    // The window shows it by the number of the folder, which its log has too.
    const record = folderOf(workbench)?.record;
    expect(browser.address.read()).toBe(record?.id);
    expect(record?.id).not.toBe(manifestOn(browser.disk, "文档/我的片子").id);
  });

  it("goes where the last one went without asking, by a name nothing there has", async () => {
    const browser = browserOf();
    browser.disk.folder("文档");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档");
    let creating = workbench.newProject();
    await fillNew(workbench, "片子");
    await creating;
    await written(workbench);
    // Nothing is chosen this time: a dialog for a folder would have nothing to give, and fail.
    creating = workbench.newProject();
    await fillNew(workbench, "片子");
    await creating;
    await vi.waitFor(() => expect(folderOf(workbench)?.record.folder.name).toBe("片子 (2)"));
    await written(workbench);
    expect(manifestOn(browser.disk, "文档/片子 (2)").name).toBe("片子");
    expect(manifestOn(browser.disk, "文档/片子").name).toBe("片子");
  });

  it("is not made in a project, and nothing is kept as the place then", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档/原子");
    const creating = workbench.newProject();
    await fillNew(workbench, "片子");
    // The dialog stays until it is known whether the project can go there.
    await vi.waitFor(() =>
      expect(workbench.dialogs.getSnapshot()).toMatchObject({
        title: expect.stringContaining("folder.isProjectTitle"),
      }),
    );
    workbench.dialogs.answer(true);
    // The dialog is back with what people filled in, for another place.
    await vi.waitFor(() => expect(workbench.dialogs.getSnapshot()?.kind).toBe("newProject"));
    const again = workbench.dialogs.getSnapshot();
    if (again?.kind !== "newProject") throw new Error("No dialog that makes a project");
    expect(again.draft.getSnapshot()).toMatchObject({ name: "片子", place: "folder" });
    // It says no folder now, so that nothing goes anywhere the dialog does not say.
    expect(again.draft.getSnapshot().folder).toBeUndefined();
    expect(again.draft.canSubmit).toBe(false);
    workbench.dialogs.answer(undefined);
    await creating;
    expect(browser.disk.has("文档/原子/片子")).toBe(false);
    expect(await workbench.projectFolders?.lastPlace()).toBeUndefined();
  });

  it("goes only where the dialog says, whatever was chosen in one that was cancelled", async () => {
    const browser = browserOf();
    browser.disk.folder("甲");
    browser.disk.folder("乙");
    putProject(browser.disk, fixture(), "原子");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("甲");
    let creating = workbench.newProject();
    await fillNew(workbench, "第一个");
    await creating;
    await written(workbench);
    // Another place, and then nothing after all.
    creating = workbench.newProject();
    let draft = await draftOf(workbench);
    browser.disk.chooseNext("乙");
    draft.setFolder((await workbench.projectFolders!.choosePlace(draft.getSnapshot().folder))!);
    expect(draft.getSnapshot().folder?.name).toBe("乙");
    workbench.dialogs.answer(undefined);
    await creating;
    // A folder that cannot have it, and the last place is not taken in its stead.
    creating = workbench.newProject();
    draft = await draftOf(workbench);
    expect(draft.getSnapshot().folder?.name).toBe("甲");
    browser.disk.chooseNext("原子");
    draft.setFolder((await workbench.projectFolders!.choosePlace(draft.getSnapshot().folder))!);
    draft.setName("第三个");
    void draft.submit();
    expect(await readNotice(workbench)).toMatchObject({
      title: expect.stringContaining("folder.isProjectTitle"),
    });
    draft = await draftOf(workbench);
    expect(draft.canSubmit).toBe(false);
    expect(await draft.submit()).toBeUndefined();
    expect(browser.disk.has("甲/第三个")).toBe(false);
    workbench.dialogs.answer(undefined);
    await creating;
    creating = workbench.newProject();
    await fillNew(workbench, "第二个");
    await creating;
    await written(workbench);
    expect(browser.disk.has("甲/第二个/animaquill.json")).toBe(true);
    expect(browser.disk.has("乙/第二个")).toBe(false);
  });

  it("does not go to a place that is not there any more, and says so", async () => {
    const browser = browserOf();
    browser.disk.folder("甲");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("甲");
    const creating = workbench.newProject();
    const draft = await draftOf(workbench);
    draft.setFolder((await workbench.projectFolders!.choosePlace())!);
    browser.disk.remove("甲");
    draft.setName("片子");
    void draft.submit();
    expect(await readNotice(workbench)).toMatchObject({
      title: expect.stringContaining("folder.placeGoneTitle"),
    });
    const again = await draftOf(workbench);
    expect(again.getSnapshot()).toMatchObject({ name: "片子", folder: undefined });
    workbench.dialogs.answer(undefined);
    await creating;
    expect(workbench.session.store).toBeUndefined();
  });
});

describe("a project folder people open", () => {
  it("comes in once, and what changes on either side is in the other one", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const workbench = windowOf(browser);
    await openAt(browser, workbench, "文档/原子");
    expect(nameOf(workbench)).toBe("原子是什么");
    await written(workbench);
    const store = workbench.session.store;
    store?.execute({ type: "project.rename", params: { name: "改过的" } });
    await vi.waitFor(() => expect(manifestOn(browser.disk, "文档/原子").name).toBe("改过的"));
    editOnDisk(browser.disk, "notes.json", (document) => {
      document.notes[0].text = "外面写的";
    });
    await vi.waitFor(() => expect(store?.getState().notes?.["note_1"]?.text).toBe("外面写的"));
    // It said so, and it can be taken back as a whole.
    const said = workbench.notifications
      .getSnapshot()
      .find(({ message }) => message.startsWith("folder.merged"));
    expect(said?.actions?.map(({ label }) => label)).toContain("folder.undoMerge");
    said?.actions?.find(({ label }) => label === "folder.undoMerge")?.run();
    await vi.waitFor(() => expect(store?.getState().notes?.["note_1"]?.text).not.toBe("外面写的"));
    await vi.waitFor(() =>
      expect(JSON.parse(textOn(browser.disk, "notes.json")).notes[0].text).not.toBe("外面写的"),
    );
  });

  it("that was dropped opens after people let the editor write it", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const workbench = windowOf(browser);
    workbench.projectFolders?.dropped(browser.disk.drop("文档/原子"));
    expect(await answer(workbench, true)).toMatchObject({ title: "transfer.codeTitle" });
    await vi.waitFor(() => expect(nameOf(workbench)).toBe("原子是什么"));
    await written(workbench);
  });

  it("that was dropped where the browser does not let it ask opens with one more press", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const workbench = windowOf(browser);
    const transfer = browser.disk.drop("文档/原子");
    // This browser does not count dropping as a click.
    browser.disk.activation = false;
    workbench.projectFolders?.dropped(transfer);
    await vi.waitFor(() =>
      expect(workbench.dialogs.getSnapshot()).toMatchObject({
        title: expect.stringContaining("folder.openTitle"),
      }),
    );
    browser.disk.activation = true;
    workbench.dialogs.answer(true);
    expect(await answer(workbench, true)).toMatchObject({ title: "transfer.codeTitle" });
    await vi.waitFor(() => expect(nameOf(workbench)).toBe("原子是什么"));
    await written(workbench);
  });

  it("that is empty can become a new project", async () => {
    const browser = browserOf();
    browser.disk.folder("文档/空的");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档/空的");
    const opening = workbench.openFolder();
    expect(await answer(workbench, true)).toMatchObject({
      title: expect.stringContaining("folder.emptyTitle"),
    });
    await answer(workbench, "空的里的");
    await opening;
    expect(nameOf(workbench)).toBe("空的里的");
    await written(workbench);
    expect(manifestOn(browser.disk, "文档/空的").name).toBe("空的里的");
  });

  it("with a timeline that cannot be read says so first, and leaves that file as it is", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const path = "文档/原子/timelines/main/timeline.json";
    const good = browser.disk.text(path);
    const broken = good.replace(/\}\s*$/, ",}");
    browser.disk.write(path, broken);
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档/原子");
    const leaving = workbench.openFolder();
    expect(await answer(workbench, false)).toMatchObject({
      title: expect.stringContaining("folder.broken.title"),
    });
    await leaving;
    expect(workbench.session.store).toBeUndefined();

    browser.disk.chooseNext("文档/原子");
    const opening = workbench.openFolder();
    await answer(workbench, true);
    expect(await answer(workbench, true)).toMatchObject({ title: "transfer.codeTitle" });
    await opening;
    const store = workbench.session.store;
    store?.execute({ type: "project.rename", params: { name: "先改着" } });
    await vi.waitFor(() => expect(manifestOn(browser.disk, "文档/原子").name).toBe("先改着"));
    expect(browser.disk.text(path)).toBe(broken);
    // Put right, it comes in.
    browser.disk.write(path, good);
    await vi.waitFor(() =>
      expect(Object.keys(store?.getState().timelines["main"]?.clips ?? {}).length).toBeGreaterThan(
        3,
      ),
    );
  });

  it("that is no project is said to be none, and nothing opens", async () => {
    const browser = browserOf();
    browser.disk.write("文档/别的/笔记.txt", "笔记");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档/别的");
    const opening = workbench.openFolder();
    expect(await answer(workbench, true)).toMatchObject({
      message: "folder.refused.not-a-project",
    });
    await opening;
    expect(workbench.session.store).toBeUndefined();
  });
});

describe("a project folder after a reload", () => {
  it("opens again by itself while the editor may write it", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const first = windowOf(browser);
    await openAt(browser, first, "文档/原子");
    await written(first);
    await first.projectFolders?.close();
    const again = windowOf(browser);
    await again.load();
    await again.resume();
    expect(nameOf(again)).toBe("原子是什么");
    expect(folderOf(again)?.record.folder.name).toBe("原子");
  });

  it("waits for people to let the editor at it, and opens with one press", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const first = windowOf(browser);
    await openAt(browser, first, "文档/原子");
    await written(first);
    await first.projectFolders?.close();
    // The browser was closed: it asks again, once people do something.
    browser.disk.forgetPermissions();
    const again = windowOf(browser);
    await again.load();
    await again.resume();
    expect(again.session.store).toBeUndefined();
    const waiting = again.projectFolders?.getSnapshot().waiting;
    expect(waiting).toMatchObject({ status: "ask", record: { name: "原子是什么" } });
    // The address stays, or a reload would not come back to it.
    expect(browser.address.read()).toBe(waiting?.record.id);
    browser.disk.activation = true;
    await again.projectFolders?.openRecent(waiting!.record);
    expect(nameOf(again)).toBe("原子是什么");
    expect(again.projectFolders?.getSnapshot().waiting).toBeUndefined();
  });

  it("comes from the folder again where the browser lost its log", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const first = windowOf(browser);
    await openAt(browser, first, "文档/原子");
    await written(first);
    const id = folderOf(first)?.record.id as string;
    await first.closeProject();
    // As when the data of the site was cleared, but for the folders the browser knows.
    await browser.library.remove(id, { folder: true });
    browser.address.write(id);
    const again = windowOf(browser);
    await again.load();
    const resuming = again.resume();
    expect(await answer(again, true)).toMatchObject({ title: "transfer.codeTitle" });
    await resuming;
    expect(nameOf(again)).toBe("原子是什么");
    expect(folderOf(again)?.record.id).toBe(id);
  });

  it("that is not where it was can be found again, and is the same project", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const first = windowOf(browser);
    await openAt(browser, first, "文档/原子");
    await written(first);
    await first.projectFolders?.close();
    browser.disk.move("文档/原子", "桌面/原子");
    const again = windowOf(browser);
    await again.load();
    await again.resume();
    const waiting = again.projectFolders?.getSnapshot().waiting;
    expect(waiting).toMatchObject({ status: "gone" });
    browser.disk.chooseNext("桌面/原子");
    await again.projectFolders?.findAgain(waiting!.record);
    expect(nameOf(again)).toBe("原子是什么");
    expect(folderOf(again)?.record.id).toBe(waiting?.record.id);
  });
});

describe("the open project folder", () => {
  it("gets what is waiting when people press Ctrl+S, and lets go for the next project", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const workbench = windowOf(browser);
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    const session = workbench.projectFolders?.session;
    workbench.session.store?.execute({ type: "project.rename", params: { name: "马上写" } });
    await workbench.save();
    expect(manifestOn(browser.disk, "文档/原子").name).toBe("马上写");
    // Another project: the folder is written and let go, for whichever window comes next.
    await workbench.closeProject();
    expect(session?.getSnapshot().role).toBe("closed");
    expect(folderOf(workbench)).toBeUndefined();
    expect(workbench.problems.getSnapshot().problems).toEqual([]);
  });

  it("is written by one window, and the other one says so", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/原子");
    const first = windowOf(browser);
    await openAt(browser, first, "文档/原子");
    await written(first);
    const second = windowOf(browser);
    await second.load();
    await second.resume();
    expect(nameOf(second)).toBe("原子是什么");
    await vi.waitFor(() => expect(folderOf(second)?.snapshot.status).toBe("elsewhere"));
    // Nothing comes in there twice, and nothing is said about the folder there.
    expect(notices(second).filter((notice) => notice.startsWith("folder."))).toEqual([]);
  });
});

/** Runs until done, answering every question with what `answers` says, and notes what was asked. */
async function answering(
  workbench: Workbench,
  work: Promise<unknown>,
  answers: (asked: { kind?: string; title?: string; message?: string }) => unknown,
) {
  const asked: { kind?: string; title?: string; message?: string; danger?: boolean }[] = [];
  const state = { done: false };
  const pressed = new Set<number>();
  let tried = false;
  void work.finally(() => {
    state.done = true;
  });
  // A project of a folder is made on after the dialog that makes it is over (it ends once the
  // press went on), so questions can still come: wait for a quiet moment too.
  let quiet = 0;
  while (!state.done || quiet < 10) {
    quiet = state.done && workbench.dialogs.getSnapshot() === undefined ? quiet + 1 : 0;
    const dialog = workbench.dialogs.getSnapshot() as
      { kind?: string; title?: string; message?: string; danger?: boolean } | undefined;
    const shown = workbench.dialogs.getSnapshot();
    if (shown?.kind === "newProject") {
      // The dialog that makes a project: the name is what a prompt said, and the press asks for the
      // folder. It goes by itself once the project is made.
      if (tried && !pressed.has(shown.id)) {
        // It is back, as the project could not go there: people leave it at that.
        workbench.dialogs.answer(undefined);
      } else if (!pressed.has(shown.id)) {
        pressed.add(shown.id);
        asked.push({ kind: "newProject" });
        shown.draft.setName(String(answers({ kind: "prompt" })));
        await intoFolder(workbench, shown.draft);
        void shown.draft.submit();
        tried = true;
      }
    } else if (dialog && dialog.kind !== "progress") {
      asked.push(dialog);
      workbench.dialogs.answer(answers(dialog) as never);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await work;
  return asked;
}

const titles = (asked: readonly { title?: string }[]) => asked.map(({ title }) => title ?? "");

function emptied(disk: MemoryDisk, path: string) {
  for (const name of disk.names(path)) disk.remove(`${path}/${name}`);
}

/** The example project with another id and name. */
function anotherProject(id: string, name: string) {
  const files = fixture();
  const manifest = JSON.parse(files.get(MANIFEST_FILE) as string);
  files.set(MANIFEST_FILE, JSON.stringify({ ...manifest, id, name }, null, 2));
  return files;
}

/** Opens the example project from its folder, and lets go of it again. */
async function knownFolder(browser: ReturnType<typeof browserOf>, workbench: Workbench) {
  putProject(browser.disk, fixture(), "文档/原子");
  await openAt(browser, workbench, "文档/原子");
  await written(workbench);
  const record = folderOf(workbench)?.record;
  await workbench.closeProject();
  if (!record) throw new Error("Nothing opened");
  return record;
}

describe("a folder this browser knows", () => {
  it("that holds another project now opens that one, as the only record of the folder", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    await knownFolder(browser, workbench);
    emptied(browser.disk, "文档/原子");
    putProject(browser.disk, anotherProject("another", "另一个"), "文档/原子");
    browser.disk.chooseNext("文档/原子");
    const asked = await answering(workbench, workbench.openFolder(), () => true);
    expect(titles(asked)[0]).toContain("folder.replacedTitle");
    expect(workbench.session.store?.getState().manifest.id).toBe("another");
    expect(await workbench.projectFolders?.list()).toHaveLength(1);
  });

  it("that was emptied opens its project, which can be put back", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    const record = await knownFolder(browser, workbench);
    emptied(browser.disk, "文档/原子");
    browser.disk.chooseNext("文档/原子");
    const asked = await answering(workbench, workbench.openFolder(), () => true);
    expect(titles(asked).some((title) => title.includes("folder.emptyTitle"))).toBe(false);
    expect(folderOf(workbench)?.record.id).toBe(record.id);
    await vi.waitFor(() =>
      expect(folderOf(workbench)?.snapshot.trouble).toEqual({ reason: "manifest-gone" }),
    );
    await workbench.projectFolders?.writeEditorContent();
    await written(workbench);
    expect(manifestOn(browser.disk, "文档/原子").name).toBe("原子是什么");
    expect(await workbench.projectFolders?.list()).toHaveLength(1);
  });

  it("without animaquill.json opens its project too, and is not refused", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    const record = await knownFolder(browser, workbench);
    browser.disk.remove(`文档/原子/${MANIFEST_FILE}`);
    browser.disk.chooseNext("文档/原子");
    const asked = await answering(workbench, workbench.openFolder(), () => true);
    expect(asked.map(({ message }) => message)).not.toContain("folder.refused.not-a-project");
    expect(folderOf(workbench)?.record.id).toBe(record.id);
  });

  it("in a newer format does not open, and its files stay as they are", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    const record = await knownFolder(browser, workbench);
    const path = `文档/原子/${MANIFEST_FILE}`;
    const manifest = JSON.parse(browser.disk.text(path));
    browser.disk.write(path, JSON.stringify({ ...manifest, formatVersion: 99 }, null, 2));
    const before = browser.disk.text(path);
    const asked = await answering(
      workbench,
      workbench.projectFolders!.openRecent(record),
      () => true,
    );
    expect(asked.map(({ message }) => message)).toContain("folder.refused.too-new");
    expect(workbench.session.store).toBeUndefined();
    expect(browser.disk.text(path)).toBe(before);
  });

  it("that moved while the browser was closed is offered as that folder, with what it had", async () => {
    const browser = browserOf();
    const first = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, first, "文档/原子");
    await written(first);
    // A change the folder does not get, as when the page went away right after it.
    browser.disk.block("文档/原子");
    first.session.store?.execute({ type: "project.rename", params: { name: "只在日志里" } });
    await first.session.trySave();
    await first.projectFolders?.close();
    browser.disk.forgetPermissions();
    browser.disk.move("文档/原子", "桌面/原子");
    const again = windowOf(browser);
    browser.disk.chooseNext("桌面/原子");
    const asked = await answering(again, again.openFolder(), (dialog) =>
      dialog.kind === "choice" ? "moved" : true,
    );
    expect(titles(asked).some((title) => title.includes("folder.movedTitle"))).toBe(true);
    expect(nameOf(again)).toBe("只在日志里");
    expect(await again.projectFolders?.list()).toHaveLength(1);
  });
});

describe("a new project", () => {
  it("goes into a folder of its own also where a project would take files for its own", async () => {
    const browser = browserOf();
    browser.disk.write("文档/仓库/README.md", "# 说明");
    browser.disk.write("文档/仓库/code/util.py", "print('别人的')\n");
    const workbench = windowOf(browser);
    browser.disk.chooseNext("文档/仓库");
    const asked = await answering(workbench, workbench.newProject(), (dialog) =>
      dialog.kind === "prompt" ? "我的片子" : true,
    );
    // Nothing to choose: a new project always gets a folder of its own.
    expect(asked.some(({ kind }) => kind === "choice")).toBe(false);
    await written(workbench);
    expect(manifestOn(browser.disk, "文档/仓库/我的片子").name).toBe("我的片子");
    expect(browser.disk.text("文档/仓库/code/util.py")).toBe("print('别人的')\n");
  });

  it("does not go into the folder of a project this browser knows", async () => {
    const browser = browserOf();
    const outer = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, outer, "文档/原子");
    await written(outer);
    const other = windowOf(browser);
    browser.disk.chooseNext("文档/原子/scenes");
    const asked = await answering(other, other.newProject(), (dialog) =>
      dialog.kind === "prompt" ? "嵌套的" : true,
    );
    expect(titles(asked)).toContain('folder.insideTitle {"folder":"scenes"}');
    expect(other.session.store).toBeUndefined();
    expect(browser.disk.has("文档/原子/scenes/嵌套的")).toBe(false);
  });

  it("can go next to a project in a folder, and where only what systems leave is", async () => {
    const browser = browserOf();
    putProject(browser.disk, fixture(), "文档/作品/片子A");
    browser.disk.write("文档/新的/.DS_Store", "x");
    const workbench = windowOf(browser);
    const projects = workbench.projectFolders?.projects;
    browser.disk.chooseNext("文档/作品");
    const works = await browser.localFolders.choose();
    expect(await projects?.placeFor(works!, "片子B")).toMatchObject({ kind: "other" });
    browser.disk.chooseNext("文档/新的");
    const fresh = await browser.localFolders.choose();
    expect(await projects?.placeFor(fresh!, "片子")).toEqual({ kind: "empty" });
  });
});

describe("what comes in from outside", () => {
  it("only partly says so, and lists what did not, and where the folder's side is", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    // Tags, changed outside: only people can change them, so that does not come in.
    const path = "文档/原子/animaquill.json";
    const manifest = JSON.parse(browser.disk.text(path));
    manifest.tags = [{ name: "外面改的", color: "#888888" }];
    browser.disk.write(path, JSON.stringify(manifest, null, 2));
    await vi.waitFor(() =>
      expect(notices(workbench).some((notice) => notice.startsWith("folder.mergedPartly"))).toBe(
        true,
      ),
    );
    const listed = workbench.problems.getSnapshot().problems;
    expect(listed.some(({ text }) => text.includes("folder.keptIn"))).toBe(true);
  });

  it("says in which place of a file something is wrong, for people and AI to find", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    editOnDisk(browser.disk, "notes.json", (document) => {
      document.notes[0].text = 5;
    });
    await vi.waitFor(() =>
      expect(workbench.problems.getSnapshot().problems).toContainEqual(
        expect.objectContaining({ file: "notes.json", place: "notes.0.text" }),
      ),
    );
  });

  it("taken back keeps what the folder had first, and can come back", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    editOnDisk(browser.disk, "notes.json", (document) => {
      document.notes[0].text = "外面写的";
    });
    const store = workbench.session.store;
    await vi.waitFor(() => expect(store?.getState().notes?.["note_1"]?.text).toBe("外面写的"));
    const merged = workbench.notifications
      .getSnapshot()
      .find(({ message }) => message.startsWith("folder.merged"));
    merged?.actions?.find(({ label }) => label === "folder.undoMerge")?.run();
    await vi.waitFor(() => expect(store?.getState().notes?.["note_1"]?.text).not.toBe("外面写的"));
    const kept = browser.disk
      .names("文档/原子/.animaquill/recovered")
      .map((stamp) => browser.disk.text(`文档/原子/.animaquill/recovered/${stamp}/notes.json`));
    expect(kept.some((text) => text.includes("外面写的"))).toBe(true);
    const undone = workbench.notifications
      .getSnapshot()
      .find(({ message }) => message.startsWith("folder.undone"));
    // Where it went, as it was written.
    const [stamp] = browser.disk.names("文档/原子/.animaquill/recovered");
    expect(undone?.message).toContain(`.animaquill/recovered/${stamp}`);
    undone?.actions?.find(({ label }) => label === "folder.redoMerge")?.run();
    expect(store?.getState().notes?.["note_1"]?.text).toBe("外面写的");
  });

  it("is not taken back where what the folder has cannot be kept first, and people hear why", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    editOnDisk(browser.disk, "notes.json", (document) => {
      document.notes[0].text = "外面写的";
    });
    const store = workbench.session.store;
    await vi.waitFor(() => expect(store?.getState().notes?.["note_1"]?.text).toBe("外面写的"));
    // No room for the copy.
    browser.disk.failWrites("文档/原子/.animaquill/.gitignore", { times: 1000 });
    const merged = workbench.notifications
      .getSnapshot()
      .find(({ message }) => message.startsWith("folder.merged"));
    merged?.actions?.find(({ label }) => label === "folder.undoMerge")?.run();
    await vi.waitFor(() =>
      expect(notices(workbench)).toContainEqual(expect.stringContaining("folder.undoNotKept")),
    );
    expect(
      notices(workbench).find((message) => message.startsWith("folder.undoNotKept")),
    ).toContain("folder.notKept.full");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(store?.getState().notes?.["note_1"]?.text).toBe("外面写的");
    expect(textOn(browser.disk, "notes.json")).toContain("外面写的");
    expect(notices(workbench).some((message) => message.startsWith("folder.undone"))).toBe(false);
  });
});

describe("a project whose folder was deleted", () => {
  it("can be written somewhere else from what the browser has, and only then", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    browser.disk.failWrites(`文档/原子/${MANIFEST_FILE}`, { times: 1000 });
    workbench.session.store?.execute({ type: "project.rename", params: { name: "只在浏览器里" } });
    await workbench.session.trySave();
    const record = folderOf(workbench)!.record;
    await workbench.closeProject();
    browser.disk.remove("文档/原子");
    // Taking it off the list now loses the only copy: people are told so.
    const removing = workbench.projectFolders!.remove(record);
    expect(await answer(workbench, false)).toMatchObject({
      message: "folder.removeOnlyCopy",
      danger: true,
    });
    expect(await removing).toBe(false);
    browser.disk.folder("桌面/新地方");
    browser.disk.chooseNext("桌面/新地方");
    const asked = await answering(
      workbench,
      workbench.projectFolders!.openRecent(record),
      (dialog) => (dialog.kind === "choice" ? "elsewhere" : true),
    );
    expect(titles(asked)[0]).toContain("folder.goneTitle");
    await written(workbench);
    expect(manifestOn(browser.disk, "桌面/新地方").name).toBe("只在浏览器里");
    expect(folderOf(workbench)?.record.id).toBe(record.id);
  });
});

describe("a project whose folder is gone, written somewhere else", () => {
  async function gone() {
    const browser = browserOf();
    const workbench = windowOf(browser);
    putProject(browser.disk, fixture(), "文档/原子");
    await openAt(browser, workbench, "文档/原子");
    await written(workbench);
    const record = folderOf(workbench)!.record;
    await workbench.closeProject();
    return { browser, workbench, record };
  }

  it("is said first to leave the files of its assets behind, and later where they belong", async () => {
    const { browser, workbench, record } = await gone();
    browser.disk.remove("文档/原子");
    browser.disk.folder("桌面/新地方");
    browser.disk.chooseNext("桌面/新地方");
    const asked = await answering(
      workbench,
      workbench.projectFolders!.saveElsewhere(record),
      (dialog) => (dialog.kind === "choice" ? "elsewhere" : true),
    );
    expect(asked[0]).toMatchObject({
      title: expect.stringContaining("folder.elsewhereTitle"),
      message: "folder.elsewhereMessage",
    });
    await written(workbench);
    await workbench.projectFolders?.assetsChecked();
    const listed = workbench.problems.getSnapshot().problems.map(({ text }) => text);
    expect(listed).toContain("folder.assetsLeftBehind");
  });

  it("can be found again instead, as a folder that only moved, which has its files", async () => {
    const { browser, workbench, record } = await gone();
    browser.disk.move("文档/原子", "桌面/原子");
    browser.disk.chooseNext("桌面/原子");
    const asked = await answering(
      workbench,
      workbench.projectFolders!.saveElsewhere(record),
      (dialog) => (dialog.kind === "choice" ? "find" : true),
    );
    expect(titles(asked)[0]).toContain("folder.elsewhereTitle");
    expect(nameOf(workbench)).toBe("原子是什么");
    expect(browser.disk.has("桌面/新地方")).toBe(false);
    await workbench.projectFolders?.assetsChecked();
    const listed = workbench.problems.getSnapshot().problems.map(({ text }) => text);
    expect(listed).not.toContain("folder.assetsLeftBehind");
  });
});

describe("the log of a project folder", () => {
  it("is no project of the browser, also where its record cannot be found", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    const record = await knownFolder(browser, workbench);
    expect((await browser.library.list()).find(({ id }) => id === record.id)).toMatchObject({
      folder: true,
    });
    await browser.localFolders.records.remove(record.id);
    browser.address.write(record.id);
    const again = windowOf(browser);
    await again.load();
    await again.resume();
    expect(again.session.store).toBeUndefined();
  });

  it("opens by the address only once the page is there to ask people things", async () => {
    const browser = browserOf();
    const workbench = windowOf(browser);
    const record = await knownFolder(browser, workbench);
    browser.address.write(record.id);
    const again = windowOf(browser);
    await again.load();
    expect(again.session.store).toBeUndefined();
    await again.resume();
    expect(nameOf(again)).toBe("原子是什么");
  });
});

describe("a dropped folder", () => {
  it("that is no project is said to be none before the browser asks to write it", async () => {
    const browser = browserOf();
    browser.disk.write("文档/别的/笔记.txt", "笔记");
    // Were the browser to ask, people would say no, and nothing would be said.
    browser.disk.answer = "refuse";
    const workbench = windowOf(browser);
    workbench.projectFolders?.dropped(browser.disk.drop("文档/别的"));
    expect(await answer(workbench, true)).toMatchObject({
      message: "folder.refused.not-a-project",
    });
  });
});
