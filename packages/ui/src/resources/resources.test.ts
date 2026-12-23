import type { SettingsStore } from "@animaquill/host";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import zhCN from "../i18n/zh-CN.json";
import { ResourceHabits } from "./habits.ts";
import { browse, steadyRecent, usedNow, type Resource, type Sorting } from "./resources.ts";
import { loopShare } from "./transition-preview.ts";
import { builtInTransitions, isBuiltInSoundId, isChosen } from "./transitions.ts";
import type { AttachContext } from "../timeline/transition-place.ts";
import { placeOfResource } from "./library-state.ts";

const resource = (
  id: string,
  type: string,
  tags: readonly string[] = [],
  source: Resource["source"] = { kind: "built-in" },
): Resource<null> => ({ id, source, type, name: id, tags, data: null });

const list = [
  resource("淡入", "transition.enter", ["柔和"]),
  resource("叠化", "transition.join", ["柔和"]),
  resource("推入", "transition.enter", ["运动", "有方向"]),
  resource("墨迹", "transition.join", [], { kind: "project" }),
  resource("我的", "transition.exit", [], { kind: "project" }),
];
const types = ["transition.enter", "transition.join", "transition.exit"];
const shape = (groups: ReturnType<typeof browse<null>>) =>
  groups.map(({ id, items }) => [id, items.map((item) => item.id)]);

describe("browsing resources", () => {
  it("groups by type in the order given, with what was used recently first", () => {
    const groups = browse(list, { query: "", grouping: "type", recent: ["叠化", "gone"], types });
    expect(shape(groups)).toEqual([
      ["recent", ["叠化"]],
      ["type:transition.enter", ["淡入", "推入"]],
      ["type:transition.join", ["叠化", "墨迹"]],
      ["type:transition.exit", ["我的"]],
    ]);
  });

  it("has what people marked before anything else, in the order they did", () => {
    const options = { query: "", grouping: "type", types } as const;
    const favorites = ["墨迹", "gone", "淡入"];
    const groups = browse(list, { ...options, recent: ["叠化"], favorites });
    expect(shape(groups).slice(0, 2)).toEqual([
      ["favorites", ["墨迹", "淡入"]],
      ["recent", ["叠化"]],
    ]);
    // They are looked through as the others are.
    const found = browse(list, { ...options, query: "淡入", recent: [], favorites });
    expect(shape(found)[0]).toEqual(["favorites", ["淡入"]]);
  });

  it("puts the type that the selection is about first", () => {
    const groups = browse(list, {
      query: "",
      grouping: "type",
      recent: [],
      types,
      firstType: "transition.join",
    });
    expect(groups[0]?.id).toBe("type:transition.join");
  });

  it("puts all of them together when people want no groups", () => {
    const groups = browse(list, { query: "", grouping: "none", recent: ["推入"], types });
    expect(shape(groups)).toEqual([
      ["recent", ["推入"]],
      ["all", ["淡入", "叠化", "推入", "墨迹", "我的"]],
    ]);
  });

  it("sorts each group as people chose, and by how well they fit while people search", () => {
    const long = (name: string, length?: number) => ({
      ...resource(name, "media.video"),
      ...(length !== undefined && { length }),
    });
    const films = [long("乙", 3), long("甲", 9), long("丙"), long("丁", 5)];
    const names = (sorting: Sorting, query = "", added: readonly string[] = []) =>
      browse(films, { query, grouping: "none", recent: [], sorting, added }).flatMap(({ items }) =>
        items.map(({ name }) => name),
      );
    expect(names("name")).toEqual(["丙", "丁", "甲", "乙"]);
    // The longest first, and what has no length at the end.
    expect(names("length")).toEqual(["甲", "丁", "乙", "丙"]);
    // What came in last first; the rest, which came in elsewhere, by name.
    expect(names("added", "", ["丁", "乙"])).toEqual(["丁", "乙", "丙", "甲"]);
    expect(names("added", "甲", ["丁"])).toEqual(["甲"]);
  });

  it("groups by tag, one in each of its tags, and those without one last", () => {
    const groups = browse(list, { query: "", grouping: "tag", recent: [], types });
    expect(groups.at(-1)).toMatchObject({ id: "tag:", items: [{ id: "墨迹" }, { id: "我的" }] });
    expect(groups.find(({ id }) => id === "tag:柔和")?.items.map(({ id }) => id)).toEqual([
      "淡入",
      "叠化",
    ]);
    expect(groups.filter(({ items }) => items.some(({ id }) => id === "推入"))).toHaveLength(2);
  });

  it("keeps what fits a search, by its name or its tags, and drops empty groups", () => {
    const byName = browse(list, { query: "叠", grouping: "type", recent: ["淡入"], types });
    expect(shape(byName)).toEqual([["type:transition.join", ["叠化"]]]);
    const byTag = browse(list, { query: "运动", grouping: "type", recent: [], types });
    expect(shape(byTag)).toEqual([["type:transition.enter", ["推入"]]]);
    expect(browse(list, { query: "没有", grouping: "type", recent: [], types })).toEqual([]);
  });
});

describe("what was used recently, in a list that is open", () => {
  /** Uses some ids one after the other, as people do, and gives the order the list keeps. */
  const use = (order: readonly string[], ids: readonly string[], shows = 3) => {
    let saved = order;
    let kept = order;
    for (const id of ids) {
      const next = usedNow(saved, id, 40);
      kept = steadyRecent(kept, saved, next, new Set(kept.slice(0, shows)));
      saved = next;
    }
    return { kept, saved };
  };

  it("leaves what shows where it is when it is used again", () => {
    const { kept, saved } = use(["a", "b", "c", "d"], ["c", "b", "a"]);
    expect(kept).toEqual(["a", "b", "c", "d"]);
    expect(saved).toEqual(["a", "b", "c", "d"]);
    expect(use(["a", "b", "c", "d"], ["c"]).kept).toEqual(["a", "b", "c", "d"]);
  });

  it("puts what was not there in front, the most recent first", () => {
    expect(use(["a", "b", "c"], ["x"]).kept).toEqual(["x", "a", "b", "c"]);
    expect(use(["a", "b", "c"], ["x", "y"]).kept).toEqual(["y", "x", "a", "b", "c"]);
    // Used before, but too long ago to show: it comes to the front as well.
    expect(use(["a", "b", "c", "d", "e"], ["e"]).kept).toEqual(["e", "a", "b", "c", "d"]);
    // In front now, it shows, and stays there.
    expect(use(["a", "b", "c"], ["x", "b", "x"]).kept).toEqual(["x", "a", "b", "c"]);
  });

  it("takes several uses at once, and what another window drops or adds", () => {
    const before = ["a", "b", "c", "d"];
    // Two uses seen together: d of what did not show, b of what did.
    expect(steadyRecent(before, before, ["b", "d", "a", "c"], new Set(["a", "b", "c"]))).toEqual([
      "d",
      "a",
      "b",
      "c",
    ]);
    // Gone from what was saved, gone from the list; what another window used comes in front.
    expect(steadyRecent(before, before, ["a", "c", "d", "z"], new Set(["a", "b"]))).toEqual([
      "z",
      "a",
      "c",
      "d",
    ]);
  });
});

describe("the habits of people with resources", () => {
  function settings() {
    const saved = new Map<string, unknown>();
    let other: (value: unknown) => void = () => {};
    const store: SettingsStore = {
      load: async (key) => saved.get(key),
      save: async (key, value) => void saved.set(key, value),
      listen: (_, listener) => {
        other = listener;
        return () => {};
      },
    };
    return { store, saved, fromOtherWindow: (value: unknown) => other(value) };
  }

  it("keeps what was used, the most recent first, and the grouping of each tab", async () => {
    const { store, saved } = settings();
    const habits = new ResourceHabits(store);
    await habits.load();
    habits.used("a");
    habits.used("b");
    habits.used("a");
    habits.setGrouping("transitions", "tag");
    expect(habits.recent).toEqual(["a", "b"]);
    expect(habits.groupingOf("transitions", "type")).toBe("tag");
    expect(habits.groupingOf("effects", "type")).toBe("type");
    const again = new ResourceHabits(store);
    await again.load();
    expect(again.recent).toEqual(["a", "b"]);
    expect(saved.get("resources")).toMatchObject({ version: 1 });
  });

  it("follows other windows, and ignores what it cannot read", async () => {
    const { store, fromOtherWindow } = settings();
    const habits = new ResourceHabits(store);
    await habits.load();
    fromOtherWindow({ version: 1, recent: ["x", 3], grouping: { transitions: "nonsense" } });
    expect(habits.recent).toEqual(["x"]);
    expect(habits.groupingOf("transitions", "type")).toBe("type");
    fromOtherWindow("broken");
    expect(habits.recent).toEqual(["x"]);
  });

  it("keeps what people marked, in every window, and reads what was saved before that", async () => {
    const { store, fromOtherWindow } = settings();
    const habits = new ResourceHabits(store);
    await habits.load();
    habits.setFavorite("a", true);
    habits.setFavorite("b", true);
    habits.setFavorite("b", true);
    habits.setFavorite("a", false);
    expect(habits.getSnapshot().favorites).toEqual(["b"]);
    const again = new ResourceHabits(store);
    await again.load();
    expect(again.getSnapshot().favorites).toEqual(["b"]);
    fromOtherWindow({ version: 1, recent: [], grouping: {} });
    expect(again.getSnapshot().favorites).toEqual([]);
  });

  it("keeps which groups are closed in each tab, and reads what was saved before that", async () => {
    const { store, fromOtherWindow } = settings();
    const habits = new ResourceHabits(store);
    await habits.load();
    expect(habits.collapsedIn("assets")).toEqual([]);
    habits.setCollapsed("assets", "type:media_image", true);
    habits.setCollapsed("assets", "recent", true);
    habits.setCollapsed("assets", "recent", true);
    habits.setCollapsed("effects", "type:effect.blur", true);
    habits.setCollapsed("assets", "type:media_image", false);
    expect(habits.collapsedIn("assets")).toEqual(["recent"]);
    expect(habits.collapsedIn("effects")).toEqual(["type:effect.blur"]);
    expect(habits.collapsedIn("transitions")).toEqual([]);
    const again = new ResourceHabits(store);
    await again.load();
    expect(again.collapsedIn("assets")).toEqual(["recent"]);
    // The last window to listen hears the others.
    fromOtherWindow({ version: 1, recent: [], grouping: {} });
    expect(again.collapsedIn("assets")).toEqual([]);
    fromOtherWindow({ version: 1, recent: [], grouping: {}, collapsed: { a: ["x", 1], b: "y" } });
    expect(again.collapsedIn("a")).toEqual(["x"]);
    expect(again.collapsedIn("b")).toEqual([]);
  });
});

describe("the transitions that come with the editor", () => {
  const t = ((key: string) => {
    const value = key
      .split(".")
      .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], zhCN);
    return typeof value === "string" ? value : key;
  }) as unknown as TFunction;

  it("are listed once for each place they go, each kind on its own, with their names there", () => {
    const transitions = builtInTransitions(t, "picture");
    // One of each kind, in, between and out: which way and what color are its properties.
    expect(transitions).toHaveLength(11 + 14 + 11);
    expect(new Set(transitions.map(({ id }) => id)).size).toBe(transitions.length);
    const names = (type: string) =>
      transitions.filter((item) => item.type === type).map(({ name }) => name);
    const enters = ["淡入", "闪入", "模糊进入", "滑入", "弹入", "推入", "擦入", "形状展开"];
    expect(names("transition.enter")).toEqual([...enters, "百叶窗进入", "像素进入", "故障进入"]);
    const joins = ["叠化", "闪色", "模糊过渡", "推移", "滑动叠入", "推近拉远", "旋转缩放"];
    const more = ["甩镜头", "擦除", "形状展开", "百叶窗", "像素化", "故障", "漏光"];
    expect(names("transition.join")).toEqual([...joins, ...more]);
    expect(names("transition.exit")).toHaveLength(11);
    // Those of a kind follow each other, so that each kind has one heading.
    const sections = transitions
      .filter(({ type }) => type === "transition.join")
      .map(({ section }) => section);
    expect(sections.filter((section, index) => section !== sections[index - 1])).toEqual([
      "basic",
      "motion",
      "mask",
      "style",
    ]);
    // A fade here goes on pictures only: the fades tab has the one of sound.
    const fade = transitions.find(({ name }) => name === "淡入");
    expect(fade?.data.pick.lengths).toEqual({ picture: "0.5" });
    expect(fade?.data.media).toBe("picture");
    // As before there were two tabs, so what people used lately stays.
    expect(fade?.id).toBe("transition:built-in:fade:enter");
    expect(transitions.find(({ name }) => name === "推入")?.data.pick.name).toEqual({
      type: "push",
    });
    expect(transitions.find(({ name }) => name === "闪色")?.tags).toContain("纯色");
  });

  it("of sound are fades of their own, by what they do", () => {
    const fades = builtInTransitions(t, "sound");
    expect(fades).toHaveLength(2 * 3);
    const names = (type: string) =>
      fades.filter((item) => item.type === type).map(({ name }) => name);
    expect(names("fade.enter")).toEqual(["淡入", "线性淡入"]);
    expect(names("fade.join")).toEqual(["交叉淡化", "等增益交叉淡化"]);
    expect(names("fade.exit")).toEqual(["淡出", "线性淡出"]);
    const fade = fades.find(({ name }) => name === "淡入");
    expect(fade?.data.pick.lengths).toEqual({ sound: "0.2" });
    expect(fade?.data.media).toBe("sound");
    expect(fade?.id).toBe("transition:built-in:sound:fade:enter");
    expect(isBuiltInSoundId(fade?.id ?? "")).toBe(true);
    expect(placeOfResource(fade?.id ?? "")).toEqual({ side: "built-in", category: "fades" });
    const linear = fades.find(({ name }) => name === "线性淡入");
    expect(linear?.data.pick.lengths).toEqual({ sound: "0.2" });
    expect(linear?.tags).toEqual(["线性", "等增益"]);
    // None of them is one of pictures, and the other way round.
    const pictures = new Set(builtInTransitions(t, "picture").map(({ id }) => id));
    expect(fades.filter(({ id }) => pictures.has(id))).toEqual([]);
  });

  it("show as what is selected only in the tab of what it is on", () => {
    const [pictureFade] = builtInTransitions(t, "picture");
    const [soundFade] = builtInTransitions(t, "sound");
    if (!pictureFade || !soundFade) throw new Error("no fades");
    const on = (media: "picture" | "sound") =>
      ({
        kind: "edge",
        box: { clip: { enter: { type: "fade", duration: "0.2" } } },
        edge: "enter",
        locked: false,
        media,
      }) as unknown as AttachContext;
    expect(isChosen(on("sound"), soundFade.data)).toBe(true);
    expect(isChosen(on("sound"), pictureFade.data)).toBe(false);
    expect(isChosen(on("picture"), pictureFade.data)).toBe(true);
    expect(isChosen(on("picture"), soundFade.data)).toBe(false);
  });
});

describe("a moving preview", () => {
  it("holds at the start, plays at least long enough to see, holds at the end, and loops", () => {
    expect(loopShare(0, 0.5)).toBe(0);
    expect(loopShare(350 + 400, 0.5)).toBeCloseTo(0.5);
    expect(loopShare(350 + 800 + 100, 0.5)).toBe(1);
    expect(loopShare(350 + 800 + 350 + 350 + 400, 0.5)).toBeCloseTo(0.5);
    expect(loopShare(350 + 1000, 2)).toBeCloseTo(0.5);
  });
});
