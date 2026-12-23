/**
 * What the libraries of the protocols say about themselves: who they are, how often they tried. No
 * service needs it, and some (Kimi, Fireworks) let a page send only the key and the type of what
 * is sent: with any of these, the browser does not even ask them.
 */
const CHATTER = /^(?:x-stainless-.*|user-agent)$/i;

/**
 * `fetch` for the requests to AI services, without the chatter of the libraries. `send` is where
 * they go on from here: the browser's own `fetch`, unless the service is reached another way.
 */
export function withoutChatter(send: typeof fetch): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    const said = [...headers.keys()].filter((name) => CHATTER.test(name));
    for (const name of said) headers.delete(name);
    return send(input, { ...init, headers });
  };
}

/** Requests straight from the page to the service. */
export const plainFetch: typeof fetch = withoutChatter((input, init) =>
  globalThis.fetch(input, init),
);
