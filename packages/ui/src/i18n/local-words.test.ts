import type { CloudProjectSummary, ReleaseBlock } from "@animaquill/host";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryPlatform, TestTime } from "../cloud/cloud-support.ts";
import {
  answering,
  closeWindows,
  connectNow,
  fixtureState,
  windowOf,
} from "../cloud/projects-support.ts";
import { composeStartList } from "../cloud/start-list.ts";
import { cardPlace, cardStatus, composeCards, type ProjectCard } from "../start/cards.ts";
import { releaseBlockShort, releaseBlockText } from "../storage/platform-space.ts";
import type { DialogRequest } from "../workbench/dialogs.ts";
import {
  allLocal,
  createI18n,
  followingT,
  placedT,
  sayLocalRepositories,
  type RepositoryWords,
} from "./i18n.ts";
import zhCN from "./zh-CN.json" with { type: "json" };

/**
 * The words of repositories of the server's own (`<key>_local`): each says a text that is there,
 * the server without GitHub hears them everywhere, and what people of such a server read about
 * archiving never says GitHub where it does not mean it.
 */

const walk = (value: unknown, path = ""): [string, string][] =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, inner]) => walk(inner, path ? `${path}.${key}` : key))
    : typeof value === "string"
      ? [[path, value]]
      : [];

const all = new Map(walk(zhCN));

/**
 * Where people of a server without GitHub read about their repository: every text here that says
 * GitHub has its words for a repository of the server's own, or is one that only GitHub has.
 */
const SAID_OF_REPOSITORIES = [
  "saveStatus.",
  "github.",
  "repository.pause.",
  "repository.fix.",
  "repository.status.",
  "repository.replace",
  "repoMerge.",
  "operations.",
  "cloud.panel.",
  "cloud.open.",
  "cloud.delete.",
  "cloud.wake.",
  "cloud.takeBack.",
  "cloud.copyProblem.",
  "cloud.problem.",
  "start.hint.",
  "start.status.",
  "start.card.",
  "start.new.",
  "projectProps.storage.",
  "projectProps.general.",
  // Where assets are: since O8b repositories here have a large file storage of their own.
  "storage.uploads.",
  "storage.download",
  "storage.storedIn.",
];

/** What only GitHub has, which a server without it never shows. */
const ONLY_GITHUB = new Set([
  "cloud.panel.action.openOnGitHub",
  // Moving a repository here to GitHub: what it goes to, and its quota.
  "cloud.panel.action.moveToGitHub",
  "cloud.panel.action.seeQuota",
  "cloud.panel.action.reauthorize",
  "cloud.panel.action.reinstall",
  "cloud.panel.action.restoreApp",
  "repository.pause.goneDeleted",
  "repository.pause.uninstalled",
  "repository.pause.suspended",
  "repository.pause.archived",
  "repository.pause.protected",
  "repository.fix.goneUnauthorized",
  "repository.fix.suspended",
  "repository.fix.archived",
  "repository.fix.protected",
  "repoMerge.blocked.openOnGitHub",
  "cloud.delete.unusable",
  // The cost of GitHub's large file storage, its quota, and what is said of large files because
  // of them: never asked of, or said to, a project whose repository is here (`localRepository`).
  "storage.uploads.dialog.cost",
  "storage.uploads.dialog.seeQuota",
  "storage.uploads.dialog.acknowledge",
  "storage.uploads.problem.notAcknowledged",
  "storage.uploads.fix.quota",
  "storage.uploads.fix.acknowledgeTitle",
  "storage.uploads.notice.askOne",
  "storage.uploads.notice.askMany",
  "storage.uploads.notice.askLargeOne",
  "storage.uploads.notice.askLargeMany",
  "storage.uploads.notice.cost",
  "storage.uploads.notice.batch",
  "storage.uploads.notice.largeOne",
  "storage.uploads.notice.largeMany",
  "storage.uploads.space.seeQuota",
  "storage.downloads.problem.githubQuota",
  "storage.downloads.fix.quota",
  // A link to the repository on GitHub, which only GitHub has.
  "storage.uploads.row.seeOnGitHub",
]);

/**
 * A server with GitHub that keeps repositories of its own besides (`AQ_LOCAL_REPOS`, as the
 * backend of `npx animaquill` once it is connected to GitHub): nothing changes everywhere, and
 * whatever is said of one project is said of where its repository is. One saved here never hears
 * of GitHub (but what only GitHub has), one on GitHub never of "本机仓库". Before the server
 * without GitHub below: `sayLocalRepositories` changes the texts of the page for good.
 */
describe("a server with GitHub and repositories of its own", () => {
  afterEach(closeWindows);

  /** What a text says that it should not, for a project at `place`. */
  const wrong = (text: string | undefined, place: RepositoryWords) =>
    text !== undefined && (place === "local" ? text.includes("GitHub") : text.includes("本机仓库"));

  const summary = (
    id: string,
    place: RepositoryWords,
    more: Partial<CloudProjectSummary> = {},
  ): CloudProjectSummary => ({
    id,
    name: id,
    updatedAt: 100,
    copy: "live",
    repository: {
      id: place === "local" ? 3 : 7,
      owner: place === "local" ? "" : "ada",
      name: id,
      fullName: place === "local" ? `/${id}` : `ada/${id}`,
      private: true,
      url: place === "local" ? "" : `https://github.com/ada/${id}`,
      ...(place === "local" && { place: "local" as const }),
      state: "ready",
    },
    archive: { seq: 1, behind: false },
    ...more,
  });
  /** Each way a card of a project of the platform can stand, for a project at `place`. */
  const states = (place: RepositoryWords): CloudProjectSummary[] => [
    summary(`${place}-quiet`, place),
    summary(`${place}-released`, place, { copy: "released", releasedAt: 1 }),
    summary(`${place}-restoring`, place, { copy: "restoring", releasedAt: 1 }),
    summary(`${place}-failed-restore`, place, {
      copy: "released",
      copyProblem: { code: "unreadable", at: 1 },
    }),
    summary(`${place}-behind`, place, { archive: { seq: 1, behind: true } }),
    summary(`${place}-failing`, place, {
      archive: { seq: 1, behind: true, failingSince: Date.now() - 5 * 3600_000 },
    }),
    summary(`${place}-conflicts`, place, { attention: "conflicts" }),
    summary(`${place}-blocked`, place, { attention: "blocked" }),
    summary(`${place}-paused`, place, {
      attention: "repository",
      repository: { ...summary("x", place).repository!, state: "paused", reason: "diverged" },
    }),
  ];

  it("the cards of the start page say where each one's repository is", async () => {
    const i18n = await createI18n();
    const lists = composeStartList({
      records: [],
      projects: [],
      platform: "https://platform.test",
      links: [],
      listed: [...states("local"), ...states("github")],
      account: "user-ada",
      canDelete: true,
    });
    const cards = composeCards(lists, { marks: new Map(), groups: [] });
    expect(cards).toHaveLength(18);
    const said = (card: ProjectCard) => {
      const status = cardStatus(card, undefined, i18n.t);
      return [status.text, status.hint, cardPlace(card, i18n.t)];
    };
    for (const card of cards) {
      const place: RepositoryWords = card.name.startsWith("local") ? "local" : "github";
      for (const text of said(card))
        expect(wrong(text, place), `${card.name}: ${text}`).toBe(false);
    }
    // Where it says so in so many words.
    const byName = (name: string) => cards.find((card) => card.name === name)!;
    expect(cardStatus(byName("local-released"), undefined, i18n.t).text).toBe(
      "打开时从本机仓库取回",
    );
    expect(cardStatus(byName("github-released"), undefined, i18n.t).text).toBe(
      "打开时从 GitHub 取回",
    );
    expect(cardStatus(byName("local-quiet"), undefined, i18n.t).text).toBe("本机仓库");
    expect(cardStatus(byName("github-quiet"), undefined, i18n.t).text).toBe("ada/github-quiet");
    expect(cardStatus(byName("local-failing"), undefined, i18n.t).text).toBe("存进本机仓库失败");
    expect(cardStatus(byName("github-failing"), undefined, i18n.t).text).toBe("GitHub 同步失败");
  });

  it("deleting one asks in the words of its repository, and so does opening one that comes back", async () => {
    const time = new TestTime();
    const platform = new MemoryPlatform();
    /** A project on the platform, saved to a repository at `place`, made from another window. */
    const made = async (place: RepositoryWords) => {
      const first = await windowOf(platform, time);
      const { id, state } = fixtureState();
      await first.library.create({ id, name: "原子" }, state);
      await first.open(id);
      answering(first.dialogs, () => true);
      await connectNow(first.cloud);
      await time.advance(200);
      const project = (await first.browser.links.get(id))?.project ?? "";
      await first.cloud.close();
      await first.session.close();
      platform.repositories.set(project, {
        id: 7,
        owner: place === "local" ? "" : "ada",
        name: "atom",
        ...(place === "local" && { place: "local" as const }),
      });
      return project;
    };
    for (const place of ["local", "github"] as const) {
      const project = await made(place);
      const here = await windowOf(platform, time);
      const asked: DialogRequest[] = [];
      answering(here.dialogs, (request) => {
        asked.push(request);
        return false;
      });
      expect(await here.cloud.deleteFromCloud(project, "原子")).toBe(false);
      const [question] = asked;
      expect(question).toMatchObject({ kind: "confirm" });
      const { title, message } = question as Extract<DialogRequest, { kind: "confirm" }>;
      expect(wrong(`${title}${message}`, place), message).toBe(false);
      expect(message).toContain(place === "local" ? "本机仓库" : "GitHub");

      // Let go of on the platform, and not to be had back now: why, of where it comes from.
      const woken: DialogRequest[] = [];
      const other = await windowOf(platform, time, {
        overrides: { wake: async () => ({ copy: "released", refused: "notAllowed" }) },
      });
      answering(other.dialogs, (request) => {
        woken.push(request);
        return undefined;
      });
      await other.cloud.openCloudProject(project, {
        name: "原子",
        copy: "released",
        ...(place === "local" && { place }),
      });
      const said = woken.map((request) => JSON.stringify(request)).join("");
      expect(said).not.toBe("");
      expect(wrong(said, place), said).toBe(false);
    }
  });

  it("what is said of the open project follows the place of its repository", async () => {
    const i18n = await createI18n();
    let place: RepositoryWords | undefined = "local";
    const t = followingT(i18n.t, () => place);
    const keys = [
      "repoMerge.notice.merged",
      "repoMerge.notice.away",
      "repoMerge.notice.conflicts",
      "repoMerge.list.title",
      "repoMerge.undo.title",
      "repoMerge.undo.message",
      "operations.github",
      "operations.source.github",
      "cloud.takeBack.message",
      "cloud.open.restoringReleased",
      "storage.uploads.notice.allDone",
      "storage.uploads.badge.lfs",
      "projectProps.general.nameRepository",
    ];
    for (const key of keys) expect(t(key as never, { count: 2 }), key).not.toContain("GitHub");
    place = undefined;
    for (const key of keys) expect(t(key as never, { count: 2 }), key).not.toContain("本机仓库");
    expect(t("repoMerge.notice.merged" as never, { count: 2 })).toContain("GitHub");
  });

  it("the whole page says the server's own only where it has no GitHub at all", () => {
    const signedIn = { status: "signedIn", name: "本机", appInstalled: false } as const;
    // A server without GitHub.
    expect(allLocal({ ...signedIn, repositories: "local", localRepositories: true })).toBe(true);
    // One with GitHub too, for someone without an account there whose new projects go here: the
    // projects of the others on GitHub are said to be there.
    expect(
      allLocal({
        ...signedIn,
        repositories: "local",
        localRepositories: true,
        githubConfigured: true,
      }),
    ).toBe(false);
    expect(allLocal({ ...signedIn, repositories: "github", localRepositories: true })).toBe(false);
    // The platform's, which says nothing of it.
    expect(allLocal({ ...signedIn, appInstalled: true })).toBe(false);
    expect(allLocal({ status: "signedOut" })).toBe(false);
  });

  it("each project on the storage page is said of its own repository", async () => {
    const i18n = await createI18n();
    const whys: ReleaseBlock[] = [
      { code: "neverArchived" },
      { code: "pending" },
      { code: "busy" },
      { code: "paused", reason: "diverged" },
      { code: "failing" },
    ] as ReleaseBlock[];
    for (const place of ["local", "github"] as const) {
      const t = placedT(i18n.t, place);
      for (const why of whys) {
        const { text } = releaseBlockText(why, t);
        expect(wrong(text, place), text).toBe(false);
        expect(wrong(releaseBlockShort(why, t), place)).toBe(false);
      }
      for (const key of [
        "storage.platform.released",
        "storage.platform.restoring",
        "storage.platform.confirmMessage",
        "storage.platform.done",
        "storage.platform.full.releaseNote",
      ])
        expect(wrong(t(key as never, { name: "片子", size: "1 MB" }), place), key).toBe(false);
    }
    expect(i18n.t("storage.platform.aboutEither")).not.toMatch(/GitHub|本机仓库/);
    expect(i18n.t("storage.platform.full.releaseNoteEither")).not.toMatch(/GitHub|本机仓库/);
  });
});

describe("words of repositories of the server's own", () => {
  it("each is the other words of a text that is there", () => {
    for (const key of all.keys())
      if (key.endsWith("_local")) expect(all.has(key.slice(0, -6)), key).toBe(true);
  });

  it("every text about the repository that says GitHub has them, unless only GitHub has it", () => {
    const missing = [...all]
      .filter(
        ([key, text]) =>
          !key.endsWith("_local") &&
          text.includes("GitHub") &&
          SAID_OF_REPOSITORIES.some((prefix) => key.startsWith(prefix)) &&
          !ONLY_GITHUB.has(key) &&
          !all.has(`${key}_local`),
      )
      .map(([key]) => key);
    expect(missing).toEqual([]);
    for (const [key, text] of all)
      if (key.endsWith("_local")) expect(text, key).not.toContain("GitHub");
  });

  it("are said of one repository, or everywhere on a server that has no GitHub", async () => {
    const i18n = await createI18n();
    expect(i18n.t("saveStatus.github")).toBe("GitHub 仓库");
    expect(placedT(i18n.t, "local")("saveStatus.github")).toBe("本机仓库");
    expect(placedT(i18n.t, "github")("saveStatus.github")).toBe("GitHub 仓库");
    // A text with no words of its own stays as it is.
    expect(placedT(i18n.t, "local")("cloud.panel.action.archiveNow")).toBe("现在存档");
    sayLocalRepositories(i18n);
    expect(i18n.t("saveStatus.github")).toBe("本机仓库");
    expect(i18n.t("repository.pause.gone")).toBe("本机仓库找不到了");
    expect(i18n.t("cloud.panel.action.archiveNow")).toBe("现在存档");
  });
});
