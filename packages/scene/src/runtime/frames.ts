/**
 * A frame that a scene makes has a realm of its own, where `sealRealm` took nothing away. So no code
 * runs in any of them: each gets `sandbox=""`, which nothing inside of the frame can undo. A frame
 * takes the sandbox it has when it starts to load, so one that got it late is put in again, and that
 * happens before the browser gets to load what was in it.
 *
 * With `Connection-Allowlist` none of this is needed to keep a scene off the network. Without it,
 * this is an effort and no promise: it depends on finding every frame.
 *
 * What this uses later it takes now, because the project can replace it.
 */

/** Stands for `sandbox=""` where it is written into text, which can be the middle of a tag. */
const IN_TEXT = "on";
const XHTML = "http://www.w3.org/1999/xhtml";
const SHADOW = "shadowrootmode";

const { apply } = Reflect;
const { exec } = RegExp.prototype;
const asText = String;

/** Every way to stop in the middle of a word: `<if` and `shadowroo`, for example. */
const startsOf = (word: string) =>
  Array.from({ length: word.length }, (_, end) => word.slice(0, end + 1)).join("|");

/** A pattern that does not ask the prototype for anything, where the project may have been. */
const fixed = (source: string) => {
  const pattern = new RegExp(source, "gi");
  for (const [name, value] of Object.entries({ exec, flags: "gi", global: true, unicode: false })) {
    Object.defineProperty(pattern, name, { value });
  }
  return pattern;
};
const FRAME_TAG = fixed("<iframe(?=[\\t\\n\\f\\r />]|$)");
const SHADOW_MODE = fixed(`(?<![\\w.-])${SHADOW}(?=[\\t\\n\\f\\r ]*=)`);
const UNFINISHED = fixed(
  `(?:${startsOf("<iframe")}|(?<![\\w.-])(?:${startsOf(SHADOW)})[\\t\\n\\f\\r ]*)$`,
);
const SCRIPT = fixed("<script|^\\s*javascript:");

/** A function that takes `this` first, and that nobody can change any more. */
const free = <This, Rest extends unknown[], Result>(
  method: (this: This, ...rest: Rest) => Result,
) => Function.prototype.call.bind(method) as unknown as (of: This, ...rest: Rest) => Result;

const replaceIn = free(
  RegExp.prototype[Symbol.replace] as (this: RegExp, text: string, by: string) => string,
);

/**
 * HTML where frames run nothing, and where a shadow tree is open, because nobody could find a closed
 * one that comes as text. The first attribute of a name counts. This does not know where in the text
 * a tag is, so what it puts in has to do no matter where that is: after `a=` the first one is the
 * value of `a`, and only the second one is an attribute.
 */
export function tameHtml(html: string): string {
  return replaceIn(
    SHADOW_MODE,
    replaceIn(FRAME_TAG, html, `$& sandbox=${IN_TEXT}`),
    ` ${SHADOW}=open ${SHADOW}=open $&`,
  );
}

/**
 * The same for one of several pieces. A word that ends in the next piece would not be found in
 * either, so it gets something after it that nobody sees and that makes it another word.
 */
export const tamePiece = (html: string): string =>
  replaceIn(UNFINISHED, tameHtml(html), "$&\u200b");

/** What this uses of `trustedTypes`, which not every browser has. */
interface TrustedFactory {
  createPolicy(name: string, rules: TrustedPolicy): TrustedPolicy;
}
interface TrustedPolicy {
  createHTML(this: unknown, html: string): unknown;
}

/** So many changes at once cost more to go through than to look at the whole page. */
const MANY = 20;

export function sealFrames(warn: () => void): void {
  const getter = <Of extends object, Name extends keyof Of>(prototype: Of, name: Name) =>
    free(Object.getOwnPropertyDescriptor(prototype, name)?.get as (this: Of) => Of[Name]);
  const findIn = {
    1: free(Element.prototype.querySelectorAll),
    9: free(Document.prototype.querySelectorAll),
    11: free(DocumentFragment.prototype.querySelectorAll),
  } as unknown as Readonly<Record<number, (of: Node, selector: string) => NodeListOf<Element>>>;
  const read = free(Element.prototype.getAttribute);
  const write = free(Element.prototype.setAttribute);
  const insert = free(Node.prototype.insertBefore);
  const remove = free(Node.prototype.removeChild);
  const observe = free(MutationObserver.prototype.observe);
  const take = free(MutationObserver.prototype.takeRecords);
  const attach = free(Element.prototype.attachShadow);
  const nameOf = getter(Element.prototype, "localName");
  const spaceOf = getter(Element.prototype, "namespaceURI");
  const shadowOf = getter(Element.prototype, "shadowRoot");
  const typeOf = getter(Node.prototype, "nodeType");
  const parentOf = getter(Node.prototype, "parentNode");
  const nextOf = getter(Node.prototype, "nextSibling");
  const stateOf = getter(Document.prototype, "readyState");
  const countOf = getter(NodeList.prototype, "length");
  const framesIn = getter(HTMLCollection.prototype, "length");
  const kindOf = getter(MutationRecord.prototype, "type");
  const targetOf = getter(MutationRecord.prototype, "target");
  const attributeOf = getter(MutationRecord.prototype, "attributeName");
  const addedOf = getter(MutationRecord.prototype, "addedNodes");

  /** Nobody has to look for shadow trees until there can be one. */
  let shadows = false;
  /** Text can make a shadow tree in an element that is already known, and nothing says so. */
  let written = false;

  const isFrame = (element: Element) => {
    const name = nameOf(element);
    // One in an SVG has the name and nothing else of a frame.
    return (name === "iframe" || name === "frame") && spaceOf(element) === XHTML;
  };

  function takeOut(frame: Element): void {
    const parent = parentOf(frame);
    if (parent) remove(parent, frame);
  }

  /** `touched` when somebody changed its sandbox, and it may have started to load in between. */
  function seal(frame: Element, touched = false): void {
    if (!isFrame(frame)) return;
    try {
      // These know no sandbox.
      if (nameOf(frame) === "frame") {
        warn();
        takeOut(frame);
        return;
      }
      const page = read(frame, "srcdoc");
      const address = read(frame, "src");
      SCRIPT.lastIndex = 0;
      const wantsCode = SCRIPT.exec(page ?? address ?? "") !== null;
      SCRIPT.lastIndex = 0;
      if (wantsCode) warn();

      const sandbox = read(frame, "sandbox");
      const open = sandbox !== "" && sandbox !== IN_TEXT;
      if (!open && !touched) return;
      if (open) write(frame, "sandbox", "");
      const parent = parentOf(frame);
      const again = parent !== null && (touched || page !== null || address !== null);
      if (again) {
        const next = nextOf(frame);
        remove(parent, frame);
        insert(parent, frame, next);
      }
      // All of that comes back as records, which say nothing new. Elements of the project can have
      // code that runs right in the middle of it, and then there are more.
      const own = take(observer);
      let known = 0;
      if (open && known < own.length) {
        const record = own[known] as MutationRecord;
        if (kindOf(record) === "attributes" && targetOf(record) === frame) known += 1;
      }
      for (let left = again ? 2 : 0; left > 0 && known < own.length; left -= 1) {
        if (kindOf(own[known] as MutationRecord) === "childList") known += 1;
      }
      if (known < own.length) handle(own);
    } catch {
      // Better no frame than one that is open.
      takeOut(frame);
    }
  }

  function watch(root: Node): void {
    observe(observer, root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "srcdoc", "sandbox"],
    });
  }

  function look(within: Node): void {
    const find = findIn[typeOf(within)]!;
    const frames = find(within, "iframe, frame");
    for (let at = countOf(frames) - 1; at >= 0; at -= 1) seal(frames[at] as Element);
    if (!shadows) return;
    const all = find(within, "*");
    for (let at = countOf(all) - 1; at >= 0; at -= 1) enter(all[at] as Element);
  }

  function enter(element: Element): void {
    const root = shadowOf(element);
    if (!root) return;
    watch(root);
    look(root);
  }

  // These follow the document by themselves, and find one with a prefix in its name as well.
  const framesHere = ["iframe", "frame"].map((name) =>
    document.getElementsByTagNameNS(XHTML, name),
  );
  const anyFrames = () => framesIn(framesHere[0]!) > 0 || framesIn(framesHere[1]!) > 0;

  function handle(records: readonly MutationRecord[]): void {
    if (written) {
      written = stateOf(document) === "loading";
      look(document);
    }
    // A page being built says a lot at once, and nearly none of them has a frame.
    if (records.length > MANY && !shadows && !anyFrames()) return;
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index] as MutationRecord;
      if (kindOf(record) === "attributes") {
        seal(targetOf(record) as Element, attributeOf(record) === "sandbox");
        continue;
      }
      const added = addedOf(record);
      for (let at = countOf(added) - 1; at >= 0; at -= 1) {
        const element = added[at] as Element;
        if (typeOf(element) !== 1) continue;
        seal(element);
        if (shadows) enter(element);
        look(element);
      }
    }
  }

  const observer = new MutationObserver(handle);
  watch(document);

  Element.prototype.attachShadow = function attachShadow(init) {
    const mode = asText(init.mode) as ShadowRootMode;
    // The copy of a closed one would be one that nobody saw being made.
    const clonable = mode === "open" && Boolean(init.clonable);
    const root = attach(this, { ...init, mode, clonable });
    shadows = true;
    watch(root);
    return root;
  };

  // Text goes through the default policy of the project on its way in, which can make anything of it
  // after it was tamed. What a policy made already does not.
  const policy = (
    globalThis as { readonly trustedTypes?: TrustedFactory }
  ).trustedTypes?.createPolicy("aq-frames", { createHTML: (html) => html });
  const trust = policy && free(policy.createHTML);
  const final = (html: string): unknown => (policy && trust ? trust(policy, html) : html);

  /** Replaces a function that reads HTML, where the browser has it. */
  const reads = (of: object, name: string) => {
    const { value: real, ...rest } = Object.getOwnPropertyDescriptor(of, name) ?? {};
    if (typeof real !== "function") return;
    // What comes in pieces that this never gets to see.
    const inPieces = name.startsWith("stream");
    const isWritten = name.startsWith("write");
    const place = name.includes("Adjacent") ? 1 : 0;
    const tame = (text: unknown, change: (html: string) => string) => {
      const html = asText(text);
      const tamed = change(html);
      if (tamed !== html) shadows = written = true;
      return tamed;
    };
    const readsHtml = function readsHtml(this: unknown, ...args: unknown[]) {
      if (inPieces) throw new Error(`场景里不能用：${name}`);
      if (!isWritten) {
        args[place] = final(tame(args[place], tameHtml));
        return apply(real, this, args) as unknown;
      }
      let html = "";
      for (let at = 0; at < args.length; at += 1) html += asText(args[at]);
      return apply(real, this, [final(tame(html, tamePiece))]) as unknown;
    };
    Object.defineProperty(readsHtml, "name", { value: name });
    Object.defineProperty(of, name, { ...rest, value: readsHtml });
  };
  // Only these make shadow trees out of text. Without `Unsafe` they leave out every frame.
  const kinds = [Element, ShadowRoot, DocumentFragment, CharacterData, DocumentType, Document];
  for (const of of kinds.flatMap((kind) => [kind, kind.prototype])) {
    for (const name of Object.getOwnPropertyNames(of)) {
      if (/HTMLUnsafe$|^writeln$|^write$/.test(name)) reads(of, name);
    }
  }
}
