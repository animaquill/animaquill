/**
 * What the libraries of the protocols say about themselves: who they are, how often they tried. No
 * service needs it, and some (Kimi, Fireworks) let a page send only the key and the type of what
 * is sent: with any of these, the browser does not even ask them.
 */
const CHATTER = /^(?:x-stainless-.*|user-agent)$/i;

/** What `webPageAnswer` says, for `failureOf` to know it by. */
export const WEB_PAGE_SAID = "The address answered with a web page";

/**
 * What stands for a web page in place of an answer: the site at an address that is not the one of
 * its AI interface (a gateway without its /v1, say) shows its page there, and says that all is
 * well. The libraries make nothing of it that people understand; of an error with words they do.
 */
export const webPageAnswer = (): Response =>
  Response.json({ error: { type: "aq_web_page", message: WEB_PAGE_SAID } }, { status: 400 });

/**
 * `fetch` for the requests to AI services, without the chatter of the libraries, and with
 * `webPageAnswer` for a web page. `send` is where they go on from here: the browser's own `fetch`,
 * unless the service is reached another way.
 */
export function withoutChatter(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    const said = [...headers.keys()].filter((name) => CHATTER.test(name));
    for (const name of said) headers.delete(name);
    const response = await send(input, { ...init, headers });
    if (!response.ok || !/^text\/html\b/i.test(response.headers.get("content-type") ?? ""))
      return response;
    void response.body?.cancel().catch(() => {});
    return webPageAnswer();
  };
}

/** Requests straight from the page to the service. */
export const plainFetch: typeof fetch = withoutChatter((input, init) =>
  globalThis.fetch(input, init),
);
