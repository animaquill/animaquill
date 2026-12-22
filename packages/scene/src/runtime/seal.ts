/**
 * Takes away what opens connections, in the realm it runs in, before any code of the project. The
 * headers of the page keep a scene off the network, see `policy.ts`, and this is the second door: it
 * says in words what is wrong, and it holds in a browser that does not know all of those headers.
 * No policy there stops WebRTC.
 *
 * A frame has a realm of its own, with everything in it again. Code can only run in one that a
 * scene made when it is written in `srcdoc`, and there this comes first, or in a `javascript:`
 * address, which is taken out. All of that happens before the browser gets to load the frame.
 *
 * This function travels as text, so it has to stay on its own, with nothing from outside, and must
 * not contain the end of a script. What it uses later it takes now: the project can replace it.
 */
export function sealRealm(warn?: () => void): void {
  const scope = globalThis as unknown as Record<string, unknown>;
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "RTCDataChannel",
    "RTCIceTransport",
    "WebTransport",
    "WebSocket",
    "WebSocketStream",
    "EventSource",
    "TCPSocket",
    "TCPServerSocket",
    "UDPSocket",
    "Notification",
    "PaymentRequest",
    "PresentationRequest",
  ]) {
    const real = scope[name] as { readonly prototype?: object } | undefined;
    if (!real) continue;
    // There to be found, because libraries look for these without using them.
    const closed = function closed() {
      throw new Error(`场景里不能联网：${name}`);
    };
    Object.defineProperty(closed, "name", { value: name });
    if (real.prototype) Object.defineProperty(real.prototype, "constructor", { value: closed });
    Object.defineProperty(scope, name, { configurable: true, writable: true, value: closed });
  }
  if (typeof document === "undefined") return;

  // The system shows the picture of what plays, and gets it on its own.
  Reflect.deleteProperty(Navigator.prototype, "mediaSession");

  /** A function that takes `this` first, and that nobody can change any more. */
  const free = <This, Rest extends unknown[], Result>(
    method: (this: This, ...rest: Rest) => Result,
  ) => Function.prototype.call.bind(method) as unknown as (of: This, ...rest: Rest) => Result;
  const getter = <Of extends object, Name extends keyof Of>(prototype: Of, name: Name) =>
    free(Object.getOwnPropertyDescriptor(prototype, name)?.get as (this: Of) => Of[Name]);

  // The browser writes the tags: they may not be in here, where this is the text of a script itself.
  const script = document.createElement("script");
  script.textContent = `(${String(sealRealm)})();document.currentScript.remove()`;
  const first = script.outerHTML;
  const findAll = free(Element.prototype.querySelectorAll);
  const findAllIn = free(DocumentFragment.prototype.querySelectorAll);
  const read = free(Element.prototype.getAttribute);
  const write = free(Element.prototype.setAttribute);
  const drop = free(Element.prototype.removeAttribute);
  const startsWith = free(String.prototype.startsWith);
  const insert = free(Node.prototype.insertBefore);
  const remove = free(Node.prototype.removeChild);
  const observe = free(MutationObserver.prototype.observe);
  const nameOf = getter(Element.prototype, "localName");
  const shadowOf = getter(Element.prototype, "shadowRoot");
  const typeOf = getter(Node.prototype, "nodeType");
  const parentOf = getter(Node.prototype, "parentNode");
  const nextOf = getter(Node.prototype, "nextSibling");
  const countOf = getter(NodeList.prototype, "length");
  const kindOf = getter(MutationRecord.prototype, "type");
  const targetOf = getter(MutationRecord.prototype, "target");
  const addedOf = getter(MutationRecord.prototype, "addedNodes");
  const addressOf = getter(HTMLIFrameElement.prototype, "src");
  const frameAddressOf = getter(HTMLFrameElement.prototype, "src");

  const framesIn = getter(HTMLCollection.prototype, "length");

  /** So many changes at once cost more to go through than to look at the whole page. */
  const MANY = 20;
  /** Nobody has to look for shadow trees until there can be one. */
  let shadows = false;

  function seal(frame: Element): void {
    const inline = nameOf(frame) === "iframe";
    let changed = false;
    const page = inline ? read(frame, "srcdoc") : null;
    if (page !== null && !startsWith(page, first)) {
      write(frame, "srcdoc", first + page);
      changed = true;
    }
    const address = inline
      ? addressOf(frame as HTMLIFrameElement)
      : frameAddressOf(frame as HTMLFrameElement);
    if (startsWith(address, "javascript:")) {
      drop(frame, "src");
      changed = true;
      warn?.();
    }
    if (!changed) return;
    // What it was about to load goes with the frame that was in there.
    const parent = parentOf(frame);
    if (!parent) return;
    const next = nextOf(frame);
    remove(parent, frame);
    insert(parent, frame, next);
  }

  function watch(root: Node): void {
    observe(observer, root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "srcdoc"],
    });
  }

  function look(within: Element | ShadowRoot): void {
    const find = (selector: string) =>
      typeOf(within) === 1
        ? findAll(within as Element, selector)
        : findAllIn(within as ShadowRoot, selector);
    const frames = find("iframe, frame");
    for (let at = countOf(frames) - 1; at >= 0; at -= 1) seal(frames[at] as Element);
    if (!shadows) return;
    const all = find("*");
    for (let at = countOf(all) - 1; at >= 0; at -= 1) enter(all[at] as Element);
  }

  function enter(element: Element): void {
    const root = shadowOf(element);
    if (!root) return;
    watch(root);
    look(root);
  }

  // These follow the document by themselves.
  const framesHere = ["iframe", "frame"].map((name) => document.getElementsByTagName(name));
  const anyFrames = () => framesIn(framesHere[0]!) > 0 || framesIn(framesHere[1]!) > 0;

  const observer = new MutationObserver((records) => {
    // A page being built says a lot at once, and nearly none of them has a frame.
    if (records.length > MANY && !shadows && !anyFrames()) return;
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index] as MutationRecord;
      if (kindOf(record) === "attributes") {
        const target = targetOf(record) as Element;
        const name = nameOf(target);
        if (name === "iframe" || name === "frame") seal(target);
        continue;
      }
      const added = addedOf(record);
      for (let at = countOf(added) - 1; at >= 0; at -= 1) {
        const element = added[at] as Element;
        if (typeOf(element) !== 1) continue;
        const name = nameOf(element);
        if (name === "iframe" || name === "frame") seal(element);
        if (shadows) enter(element);
        look(element);
      }
    }
  });
  watch(document);

  const attach = free(Element.prototype.attachShadow);
  Element.prototype.attachShadow = function attachShadow(init) {
    const root = attach(this, init);
    shadows = true;
    watch(root);
    return root;
  };
  // A closed one that comes as text could not be found any more. The first attribute counts.
  const asText = String;
  const opened = (text: unknown) => {
    const html = asText(text);
    if (!/shadowrootmode/i.test(html)) return html;
    shadows = true;
    return html.replace(/shadowrootmode/gi, "shadowrootmode=open $&");
  };
  const reads = (prototype: object, name: string) => {
    const real = Object.getOwnPropertyDescriptor(prototype, name)?.value as
      ((...args: unknown[]) => unknown) | undefined;
    if (!real) return;
    const take = free(real) as (of: unknown, ...args: unknown[]) => unknown;
    const allText = name.startsWith("write");
    (prototype as Record<string, unknown>)[name] = function readsHtml(
      this: unknown,
      ...args: unknown[]
    ) {
      const written = args.map((text, at) => (allText || at === 0 ? opened(text) : text));
      return take(this, ...written);
    };
  };
  for (const prototype of [Element.prototype, ShadowRoot.prototype]) {
    reads(prototype, "setHTMLUnsafe");
  }
  reads(Document.prototype, "write");
  reads(Document.prototype, "writeln");
}
