import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { animationFrameAt, animationLength, animationOf, pictureFormatOf } from "./pictures.ts";
import { fontNames, fontsInCss, svgLength, svgSize, withNamespaces, xmlText } from "./svg.ts";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../ui/e2e/fixtures/${name}`, import.meta.url)));
const text = (value: string) => new TextEncoder().encode(value);
const iso = (...brands: string[]) =>
  new Uint8Array(
    [0, 0, 0, 8 + brands.length * 4 + 4, ...text(`ftyp${brands[0]}\0\0\0\0`)].concat(
      ...brands.slice(1).map((brand) => [...text(brand)]),
    ),
  );

describe("what a file is", () => {
  it.each([
    ["moving.gif", "gif"],
    ["moving.webp", "webp"],
    ["moving.png", "png"],
    ["moving.avif", "avif"],
    ["still.avif", "avif"],
    ["still.bmp", "bmp"],
    ["still.ico", "ico"],
    ["still.tiff", "tiff"],
    ["clip.mp4", undefined],
    ["red.webm", undefined],
  ])("%s", (name, format) => {
    expect(pictureFormatOf(fixture(name))).toBe(format);
  });

  it("goes by the brands of HEIC and AVIF, which can share the first", () => {
    expect(pictureFormatOf(iso("heic", "mif1"))).toBe("heic");
    expect(pictureFormatOf(iso("mif1", "heic"))).toBe("heic");
    expect(pictureFormatOf(iso("mif1", "avif"))).toBe("avif");
    expect(pictureFormatOf(iso("isom", "mp42"))).toBeUndefined();
  });

  it("knows a drawing by its first element, whatever comes before", () => {
    const yes = [
      `<svg xmlns="http://www.w3.org/2000/svg"/>`,
      `\uFEFF<?xml version="1.0"?>\n<!-- <html> -->\n<svg>`,
      `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd" [ <!ENTITY a "<b>"> ]>\n<svg:svg>`,
    ];
    for (const each of yes) expect(pictureFormatOf(text(each)), each).toBe("svg");
    const no = [`<!DOCTYPE html><html><svg></svg></html>`, `<svgs>`, `说明：<svg>`, "BM 说明"];
    for (const each of no) expect(pictureFormatOf(text(each)), each).toBeUndefined();
  });

  it("does not take long over a file with many comments that is no drawing", () => {
    const started = performance.now();
    for (const each of [
      "<!--a-->",
      "<?pi a?>\n",
      "<!DOCTYPE a [b]>",
      "<!-- ",
      "<!DOCTYPE [",
      " ",
    ]) {
      const start = each.repeat(3000);
      expect(pictureFormatOf(text(`${start}<html>`)), each).toBeUndefined();
    }
    expect(pictureFormatOf(text(`${"<!--a--><?pi a?>".repeat(1000)}<svg>`))).toBe("svg");
    // It took minutes with thirty of them.
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("knows the ones browsers do not have", () => {
    expect(pictureFormatOf(text("8BPS\0\x01"))).toBe("psd");
    expect(pictureFormatOf(new Uint8Array([0x4d, 0x4d, 0, 0x2a, 0]))).toBe("tiff");
  });
});

describe("a picture that moves", () => {
  it.each(["gif", "webp", "png", "avif"] as const)("says how long each frame shows: %s", (kind) => {
    const animation = animationOf(fixture(`moving.${kind}`), kind);
    expect(animation).toEqual({ type: `image/${kind}`, delays: [200, 300, 500] });
    expect(animationLength(animation as NonNullable<typeof animation>)).toBe(1);
  });

  it("is none with one frame, or when it ends too early", () => {
    expect(animationOf(fixture("still.avif"), "avif")).toBeUndefined();
    expect(animationOf(fixture("still.bmp"), "bmp")).toBeUndefined();
    for (const kind of ["gif", "webp", "png", "avif"] as const) {
      const bytes = fixture(`moving.${kind}`);
      // Whatever is cut off, it ends, and says nothing that is not there.
      for (let length = 0; length < bytes.length; length += 1) {
        const delays = animationOf(bytes.slice(0, length), kind)?.delays ?? [];
        expect(delays.length).toBeLessThanOrEqual(3);
      }
    }
  });

  it("shows a frame that says no time as long as browsers do", () => {
    const gif = fixture("moving.gif");
    for (let at = 0; at < gif.length - 8; at += 1) {
      if (gif[at] === 0x21 && gif[at + 1] === 0xf9) {
        gif[at + 4] = 0;
        gif[at + 5] = 0;
      }
    }
    expect(animationOf(gif, "gif")?.delays).toEqual([100, 100, 100]);
  });

  it("shows the frame of a moment, and the last one past its end", () => {
    const moving = { delays: [200, 300, 500] };
    const at = (seconds: number) => animationFrameAt(moving, seconds);
    expect([-1, 0, 0.19, 0.2, 0.49, 0.5, 0.99, 1, 7].map((s) => at(s))).toEqual([
      0, 0, 0, 1, 1, 2, 2, 2, 2,
    ]);
    // Sums of floats come out a little short.
    expect(at(0.2 - 1e-9)).toBe(1);
  });

  it("shows each frame for as long backwards as forwards", () => {
    const moving = { delays: Array.from({ length: 10 }, () => 100) };
    const frames = Array.from({ length: 30 }, (_, frame) => frame);
    const forwards = frames.map((frame) => animationFrameAt(moving, frame / 30));
    const backwards = frames.map((frame) => animationFrameAt(moving, 1 - frame / 30, true));
    expect(backwards).toEqual(forwards.toReversed());
    const before = (seconds: number) => animationFrameAt(moving, seconds, true);
    expect([-1, 0, 0.1, 0.1 + 1e-9, 0.9, 1, 7].map((s) => before(s))).toEqual([
      0, 0, 0, 0, 8, 9, 9,
    ]);
  });
});

describe("a drawing", () => {
  it("has its size, or that of its view, or the usual one", () => {
    expect(svgSize({ width: "64", height: "36px" })).toEqual({ width: 64, height: 36 });
    expect(svgSize({ width: "1in", height: "72pt" })).toEqual({ width: 96, height: 96 });
    expect(svgSize({ viewBox: "0 0 640 360" })).toEqual({ width: 640, height: 360 });
    expect(svgSize({ width: "100%", height: "100%", viewBox: "0,0,24,24" })).toEqual({
      width: 24,
      height: 24,
    });
    expect(svgSize({ width: "320", viewBox: "0 0 16 9" })).toEqual({ width: 320, height: 180 });
    expect(svgSize({ height: "90", viewBox: "0 0 16 9" })).toEqual({ width: 160, height: 90 });
    expect(svgSize({})).toEqual({ width: 300, height: 150 });
    expect(svgSize({ width: "0", height: "-3", viewBox: "0 0 0 9" })).toEqual({
      width: 300,
      height: 150,
    });
    // Whole pixels, in its shape also when it only says proportions.
    expect(svgSize({ viewBox: "0 0 1 1.5" })).toEqual({ width: 10, height: 15 });
    expect(svgSize({ width: "0.2", height: "0.2" })).toEqual({ width: 1, height: 1 });
  });

  it("reads lengths", () => {
    expect(svgLength(" 1.5e2 ")).toBe(150);
    expect(svgLength(".5in")).toBe(48);
    for (const none of [null, "", "50%", "auto", "10vw", "calc(1px)"])
      expect(svgLength(none), String(none)).toBeUndefined();
  });

  it("asks for fonts, apart from general ones and those that come with it", () => {
    expect(fontNames(`"PingFang SC", 'Noto Sans', Arial, sans-serif`)).toEqual([
      "PingFang SC",
      "Noto Sans",
      "Arial",
    ]);
    expect(fontNames("system-ui, inherit")).toEqual([]);
    const css = `@font-face { font-family: "Mine"; src: url(data:x) }
      /* .a { font-family: No } */ .b{font-family:Mine}.c{fill:red;font: bold 12px/1.4 Kai, serif}`;
    const { lists, own } = fontsInCss(css);
    expect(own).toEqual(["Mine"]);
    expect(lists.map((list) => fontNames(list))).toEqual([["Mine"], ["Kai"]]);
    expect(fontsInCss("fill:red;font-family:Arial").lists).toEqual(["Arial"]);
  });

  it("gets the namespaces that one copied out of a page does without", () => {
    const SVG = `xmlns="http://www.w3.org/2000/svg"`;
    const XLINK = `xmlns:xlink="http://www.w3.org/1999/xlink"`;
    expect(withNamespaces(`<!-- <svg> --><svg viewBox="0 0 1 1"><a/></svg>`)).toBe(
      `<!-- <svg> --><svg ${SVG} viewBox="0 0 1 1"><a/></svg>`,
    );
    expect(withNamespaces(`<svg ${SVG}><use xlink:href="#a"/></svg>`)).toBe(
      `<svg ${XLINK} ${SVG}><use xlink:href="#a"/></svg>`,
    );
    // What only looks like one, in a value, is none.
    expect(withNamespaces(`<svg data-a='> xmlns="b"'/>`)).toBe(
      `<svg ${SVG} data-a='> xmlns="b"'/>`,
    );
    for (const whole of [
      `<svg ${SVG} ${XLINK}><use xlink:href="#a"/></svg>`,
      `<svg xmlns = '&ns;'/>`,
      `<svg:svg xmlns:svg="http://www.w3.org/2000/svg"/>`,
      `<html><svg/></html>`,
      `<svg a="`,
    ])
      expect(withNamespaces(whole), whole).toBe(whole);
  });

  it("is read in the encoding it says", () => {
    const gbk = new Uint8Array([
      ...text(`<?xml version="1.0" encoding="GB2312"?><svg>`),
      0xd6,
      0xd0,
      0xce,
      0xc4,
    ]);
    expect(xmlText(gbk)).toContain("<svg>中文");
    expect(xmlText(text(`<?xml version="1.0" encoding="没有"?><svg>中文`))).toContain("中文");
    expect(xmlText(text("<svg>中文"))).toBe("<svg>中文");
  });
});
