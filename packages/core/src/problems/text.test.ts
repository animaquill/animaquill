import { DEFAULT_FONT, packRanges } from "@animaquill/fonts";
import { rangesOf } from "@animaquill/fonts/characters";
import { describe, expect, it } from "vitest";
import { fontAsset } from "../text/fonts.ts";
import { outputProblems, staticProblems } from "./static.ts";
import { captions, clip, stateOf, storeOf, video, type Setup } from "./test-support.ts";
import { TEXT_CODES } from "./text.ts";

const OWN = new Set<string>(TEXT_CODES);
const DEFAULT = { default: fontAsset(DEFAULT_FONT) } as NonNullable<Setup["assets"]>;

const problemsOf = (setup: Setup) =>
  staticProblems(stateOf({ assets: DEFAULT, ...setup }), { characters: rangesOf }).filter(
    ({ code }) => OWN.has(code),
  );

const said = (setup: Setup) =>
  problemsOf(setup).map(
    ({ code, subject, params, affectsOutput }) =>
      `${code} ${subject?.id} ${JSON.stringify(params)} ${affectsOutput ?? "-"}`,
  );

const text = (id: string, words: string, more: object = {}, source: object = {}) =>
  clip(id, { kind: "text", text: words, ...source }, more);

describe("the problems of texts", () => {
  it("are none for a text in the default font, also with rare characters and emoji", () => {
    const assets = { ...DEFAULT };
    const lines = [text("a", "啰𬭊氢 Hello—①\u200d\n好"), text("b", "©1", { start: "5" })];
    expect(said({ tracks: [video([]), captions(lines)], assets })).toEqual([]);
  });

  it("name the characters that no font has, on what shows them", () => {
    const line = text("a", "好\u{13000}\u{13000}\u{12000}");
    expect(said({ tracks: [video([]), captions([line])] })).toEqual([
      'glyph-missing a {"characters":"\u{13000}\u{12000}","count":2} picture',
    ]);
    expect(said({ tracks: [video([]), captions([line], { hidden: true })] })).toEqual([
      'glyph-missing a {"characters":"\u{13000}\u{12000}","count":2} -',
    ]);
    // Without the characters of the fonts nobody can tell.
    const state = stateOf({ tracks: [video([]), captions([line])], assets: DEFAULT });
    expect(staticProblems(state).filter(({ code }) => OWN.has(code))).toEqual([]);
  });

  it("go by what a font of a person says it has, and by nothing where it does not say", () => {
    const mine = (covers?: string) => ({
      ...DEFAULT,
      mine: {
        ...fontAsset(DEFAULT_FONT),
        path: "assets/mine.ttf",
        hash: "sha256-m",
        font: { family: "我的", weight: [400, 400], style: "normal", ...(covers && { covers }) },
      },
    });
    const line = text("a", "\u{13000}\u{12000}", { properties: { "text.font": "我的" } });
    const tracks = [video([line])] as Setup["tracks"];
    const has = packRanges([[0x13000, 0x13000]]);
    expect(said({ tracks, assets: mine(has) as never })).toEqual([
      'glyph-missing a {"characters":"\u{12000}","count":1} picture',
    ]);
    expect(said({ tracks, assets: mine() as never })).toEqual([]);
  });

  it("say a font that nobody has as an error that an export stops for", () => {
    const properties = { "text.font": "没有的字体" };
    const own = text("a", "好", { properties });
    const setup = {
      tracks: [video([own]), captions([text("b", "好", { start: "8" })], { properties })],
    } as Setup;
    expect(said(setup)).toEqual([
      'text-font-missing c {"font":"没有的字体"} picture',
      'text-font-missing a {"font":"没有的字体"} picture',
    ]);
    const found = problemsOf(setup);
    expect(found.every(({ severity }) => severity === "error")).toBe(true);
    // The track is only in an export that has a text of it.
    const at = (from: number, to: number) =>
      outputProblems(stateOf(setup), found, { timeline: "main", part: "picture", from, to }).map(
        ({ subject }) => subject?.id,
      );
    expect(at(0, 5)).toEqual(["a"]);
    expect(at(8, 10)).toEqual(["c"]);
  });

  it("offer to put a font of the editor into the project, once, and do not stop an export", () => {
    const properties = { "text.font": "得意黑" };
    const lines = [text("a", "好", { properties }), text("b", "好", { properties, start: "5" })];
    const setup: Setup = { tracks: [video(lines)], assets: DEFAULT };
    const [problem, ...rest] = problemsOf(setup);
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({ code: "font-not-in-project", params: { font: "得意黑" } });
    expect(problem?.affectsOutput).toBeUndefined();
    const store = storeOf(setup);
    expect(store.execute(problem?.fix as never)).toMatchObject({ ok: true });
    expect(staticProblems(store.getState()).filter(({ code }) => OWN.has(code))).toEqual([]);
  });

  it("say when nobody can read a caption in its time, by characters and letters", () => {
    const line = (words: string, duration: string, second?: string) =>
      said({
        tracks: [video([]), captions([text("a", words, { duration }, second ? { second } : {})])],
      });
    expect(line("一二三四五六七八九", "1")).toEqual([]);
    expect(line("一二三四五六七八九十，", "1")).toEqual([
      'caption-too-fast a {"seconds":1,"needed":1.2} -',
    ]);
    expect(line("abcdefghij klmnopqrst", "1")).toEqual([]);
    expect(line("好", "1", "abcdefghijklmnopqrstuvwxyz")).toEqual([
      'caption-too-fast a {"seconds":1,"needed":1.3} -',
    ]);
    // A title is there as long as people want it to be.
    expect(
      said({ tracks: [video([text("a", "一二三四五六七八九十", { duration: "0.5" })])] }),
    ).toEqual([]);
  });
});
