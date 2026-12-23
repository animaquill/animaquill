import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { describe, expect, it } from "vitest";
import { tameHtml, tamePiece } from "./frames.ts";

/** What is in the way: frames that run code, and shadow trees that nobody could find. */
function openings(html: string): string[] {
  const found: string[] = [];
  const visit = (node: Tree.Node) => {
    if ("attrs" in node) {
      const value = (name: string) =>
        node.attrs.find((attribute) => attribute.name === name)?.value;
      if (node.tagName === "iframe" && !value("sandbox")?.startsWith("on")) found.push("frame");
      // Without a value that means something there is no shadow tree.
      const closed = value("shadowrootmode")?.toLowerCase() === "closed";
      if (node.tagName === "template" && closed) found.push("shadow");
    }
    if ("content" in node) visit(node.content);
    if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  visit(parse(html));
  return found;
}

/** Always the same numbers. */
function numbers(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

describe("HTML in which nothing gets to run on its own", () => {
  it.each([
    `<iframe srcdoc="x">`,
    `<IFRAME/srcdoc=x>`,
    `<iframe sandbox="allow-scripts">`,
    `<iframe =allow-scripts srcdoc=x>`,
    `<template shadowrootmode="closed"><b></b></template>`,
    `<template shadowrootmode = c&#108;osed></template>`,
    `<template ShadowRootMode='closed'></template>`,
    `<template a=shadowrootmode=closed shadowrootmode=closed></template>`,
    `<template a= shadowrootmode=closed></template>`,
    `<template a"shadowrootmode=closed shadowrootmode=closed></template>`,
    `<template data-shadowrootmode=closed shadowrootmode=closed></template>`,
    `<template a="b"shadowrootmode=closed></template>`,
    `<p title="<iframe "><template title='shadowrootmode="' shadowrootmode="closed"></template>`,
  ])("%s", (html) => {
    expect(openings(tameHtml(html))).toEqual([]);
  });

  it("leaves everything else as it is", () => {
    const html =
      `<iframes></iframes><template data-shadowrootmode="open">shadowrootmode</template>` +
      `<p>shadowrootmode and an iframe, cats`;
    expect(tameHtml(html)).toBe(html);
    expect(tamePiece(html)).toBe(html);
    expect(tameHtml(`<template shadowrootmode="open">`)).toMatch(
      /^<template +shadowrootmode=open /,
    );
  });

  it("holds wherever the text is cut", () => {
    const pages = [
      `<div><template shadowrootmode="closed"><iframe srcdoc="x"></iframe></template></div>`,
      `<div><template a shadowrootmode \n = closed><iframe/srcdoc="x"></iframe></template></div>`,
    ];
    for (const page of pages) {
      expect(openings(page)).toEqual(["shadow", "frame"]);
      for (let first = 0; first <= page.length; first += 1) {
        for (let second = first; second <= page.length; second += 1) {
          const cut = [page.slice(0, first), page.slice(first, second), page.slice(second)];
          expect(openings(cut.map(tamePiece).join("")), JSON.stringify(cut)).toEqual([]);
        }
      }
    }
  });

  it("holds in text that makes no sense", () => {
    const words = [
      ..."<>=/\"' \n-.as",
      ..."shadowrootmode iframe template".split(" "),
      ..."<iframe |<template |</template>|shadowrootmode=closed|shadowroot|mode|<!--|-->|srcdoc=x|&#61;|<style>|</style>|<svg>".split(
        "|",
      ),
    ];
    const random = numbers(7);
    let dangerous = 0;
    for (let round = 0; round < 20_000; round += 1) {
      const pieces = Array.from({ length: 1 + random(3) }, () =>
        Array.from({ length: 1 + random(7) }, () => words[random(words.length)]).join(""),
      );
      if (openings(pieces.join("")).length > 0) dangerous += 1;
      expect(openings(pieces.map(tamePiece).join("")), JSON.stringify(pieces)).toEqual([]);
    }
    // Or this would show nothing.
    expect(dangerous).toBeGreaterThan(200);
  });
});
