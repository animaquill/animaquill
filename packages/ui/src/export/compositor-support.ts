import type { FromCompositor, ToCompositor } from "@animaquill/render";
import { ExportCompositor, type ExportCompositorOptions } from "./compositor.ts";

/** One page a compositor runs in, for tests without a browser. */
export interface FakePage {
  /** What it was told, in order. */
  readonly sent: ToCompositor[];
  readonly say: (message: FromCompositor) => void;
  removed: boolean;
  /** Set for one that does not say that it left: any other does so right away. */
  lingers: boolean;
}

/** What comes with a number to answer with. */
export type Question = Extract<ToCompositor, { readonly request: number }>;
export const isQuestion = (message: ToCompositor): message is Question =>
  "request" in message && message.type !== "focus-taken";

/** A document whose frames say hello once they are in it, and then answer each message. */
export function fakeDocument(answer: (message: ToCompositor, page: FakePage) => void) {
  const pages: FakePage[] = [];
  const listeners = new Set<(event: unknown) => void>();
  const view = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      if (type === "message") listeners.add(listener);
    },
    removeEventListener: (_: string, listener: (event: unknown) => void) =>
      void listeners.delete(listener),
  };
  const createElement = () => {
    const contentWindow = {
      parent: view,
      postMessage: (message: ToCompositor) => {
        page.sent.push(message);
        if (message.type !== "leave") answer(message, page);
        else if (!page.lingers) {
          const { nonce } = message;
          queueMicrotask(() => page.say({ type: "left", nonce }));
        }
      },
    };
    const page: FakePage = {
      sent: [],
      removed: false,
      lingers: false,
      say: (data) => {
        for (const listener of listeners) listener({ source: contentWindow, data });
      },
    };
    const remove = () => {
      page.removed = true;
    };
    const ownerDocument = { defaultView: view };
    const fixed = { style: {}, dataset: {}, setAttribute: () => {} };
    return { page, contentWindow, ownerDocument, ...fixed, remove };
  };
  const mount = {
    defaultView: view,
    addEventListener: () => {},
    removeEventListener: () => {},
    visibilityState: "visible",
    createElement,
    body: {
      append: ({ page }: ReturnType<typeof createElement>) => {
        pages.push(page);
        queueMicrotask(() => page.say({ type: "ready" }));
      },
    },
  };
  return { document: mount as unknown as Document, pages };
}

/**
 * The compositor of an export as it is, on pages of which the first loses the graphics card with the
 * first question it gets. Those after it answer with `reply`.
 */
export function losingOnce(reply: (question: Question) => FromCompositor) {
  const { document, pages } = fakeDocument((message, page) => {
    if (!isQuestion(message)) return;
    queueMicrotask(() =>
      page.say(pages.indexOf(page) === 0 ? { type: "graphics-lost" } : reply(message)),
    );
  });
  const open = (options: Partial<ExportCompositorOptions> = {}) =>
    new ExportCompositor({
      url: "/compositor.html",
      setup: { origins: [], last: undefined, compositor: "https://box.example", run: true },
      plan: { layers: [] } as unknown as ExportCompositorOptions["plan"],
      state: {} as ExportCompositorOptions["state"],
      media: async () => undefined,
      ...options,
      document,
    });
  return { open, pages };
}
