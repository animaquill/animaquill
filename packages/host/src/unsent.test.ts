import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserUnsentFiles,
  browserUnsentWords,
  unsentFileKey,
  type UnsentFiles,
} from "./unsent.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("words that were not sent", () => {
  it("are there for the next window, by place, until they are taken away", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    } as unknown as Storage;
    browserUnsentWords(() => storage).write("start", "做一个讲原子的视频");
    browserUnsentWords(() => storage).write("project_1", "把标题改大");
    const next = browserUnsentWords(() => storage);
    expect(next.read("start")).toBe("做一个讲原子的视频");
    next.write("start", undefined);
    expect(next.read("start")).toBeUndefined();
    expect(next.read("project_1")).toBe("把标题改大");
  });

  it("fail nothing where the browser keeps nothing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const words = browserUnsentWords(() => {
      throw new DOMException("No storage", "SecurityError");
    });
    words.write("start", "话");
    expect(words.read("start")).toBeUndefined();
  });
});

describe("files next to them", () => {
  const file = (name: string, text = name) => new File([text], name, { lastModified: 5 });
  const namesOf = async (files: UnsentFiles, ...keys: readonly File[]) =>
    (await files.read(keys.map(unsentFileKey))).map(({ name }) => name);

  it("are there for the next window with what is in them, and gone once they are not needed", async () => {
    const factory = new IDBFactory();
    const [voice, script] = [file("旁白.wav", "声音"), file("稿子.txt")];
    await browserUnsentFiles(() => factory).add([voice, script]);
    const next = browserUnsentFiles(() => factory);
    const [back] = await next.read([unsentFileKey(voice)]);
    expect(await back?.text()).toBe("声音");
    expect(back?.lastModified).toBe(5);
    expect(await namesOf(next, script, file("没有.png"), voice)).toEqual(["稿子.txt", "旁白.wav"]);
    await next.remove([unsentFileKey(voice)]);
    expect(await namesOf(next, voice, script)).toEqual(["稿子.txt"]);
  });

  it("do not stay for good where nothing asked for them again", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 0 });
    const files = browserUnsentFiles(
      (
        (factory) => () =>
          factory
      )(new IDBFactory()),
    );
    const old = file("很久以前.png");
    await files.add([old]);
    vi.setSystemTime(15 * 86_400_000);
    await files.add([file("今天.png")]);
    expect(await namesOf(files, old, file("今天.png"))).toEqual(["今天.png"]);
  });
});
