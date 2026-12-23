/**
 * The relay of AI services of `npx animaquill`: the browser agent talks to services through it when
 * they do not let a page read their answers (no CORS). The page sends the request to the server on
 * this computer that it came from, which passes it on to the service and the answer back as it
 * comes, and keeps none of it. The editor as a static site has none, and reaches services only
 * straight. Which requests go this way is up to the page, see `relayFetch` below.
 *
 * Node uses this file as well: the server (`packages/local`) says why it did not pass a request on
 * in the way set here.
 */

export interface AiRelay {
  /**
   * The address to use in place of the address of a service, such as https://api.example.com/v1,
   * or undefined for an address the relay does not take. Requests go to what the service's own
   * address would have them go to, under this one. It keeps the name of the service in it: pi
   * tells services apart by their address.
   */
  addressOf(baseUrl: string): string | undefined;
  /** What goes with every request through the relay, besides what the service needs. */
  readonly headers: Readonly<Record<string, string>>;
  /** What goes along as well to an address people gave, see `RELAY_OWN_HEADER`. */
  readonly ownHeaders: Readonly<Record<string, string>>;
  /** What the headers for the service are called on their way, see `RELAY_PASS_PREFIX`. */
  readonly passPrefix: string;
}

/**
 * Where the relay takes a service: one at https://<name>/<path> is at /ai-relay/https/<name>/<path>
 * of the editor's site.
 */
export const RELAY_PATH = "/ai-relay/";

/** The header without which the relay passes nothing on: only a page of its own site can send it. */
export const RELAY_HEADER = "x-animaquill-relay";

/**
 * The header that says people gave this address themselves, as for a gateway of their own. Without
 * it the relay goes to the services the editor knows and nowhere else.
 */
export const RELAY_OWN_HEADER = "x-animaquill-relay-own";

/**
 * What the headers for the service are called on their way through the relay, which takes the prefix
 * off again: so none is taken for one of this site or the connection, and the service gets the same
 * as straight from the page. The relay passes on no other headers but those that the libraries of
 * services send.
 */
export const RELAY_PASS_PREFIX = "aq-pass-";

/** The `<meta>` in the page that says the server it came from has a relay. */
export const AI_RELAY_META = "animaquill-ai-relay";

/** The address of a service through the relay at `origin`, or undefined for one it does not take. */
export function relayAddressOf(baseUrl: string, origin: string): string | undefined {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password)
    return undefined;
  if (url.search || url.hash) return undefined;
  // An address written as numbers, IPv6 in brackets or IPv4, which the relay does not go to.
  if (url.hostname.startsWith("[") || /^[\d.]+$/.test(url.hostname)) return undefined;
  return `${origin}${RELAY_PATH}https/${url.hostname}${url.pathname.replace(/\/+$/, "")}`;
}

/** The relay of the server a page came from, or undefined where it has none. */
export function aiRelayOf(
  page: Pick<Document, "querySelector">,
  origin: string,
): AiRelay | undefined {
  if (page.querySelector(`meta[name="${AI_RELAY_META}"]`) === null) return undefined;
  return {
    addressOf: (baseUrl) => relayAddressOf(baseUrl, origin),
    headers: { [RELAY_HEADER]: "1" },
    ownHeaders: { [RELAY_OWN_HEADER]: "1" },
    passPrefix: RELAY_PASS_PREFIX,
  };
}

/**
 * Why the relay did not pass a request on, or did not finish it:
 *
 * - `forbidden`: the request did not come from a page of the editor.
 * - `badTarget`: not an address it takes: only https, on port 443, to a name.
 * - `notChosen`: a service the editor does not know, without a word that people gave its address.
 * - `method`: not a request it passes on.
 * - `tooLarge`: the request is larger than it takes.
 * - `busy`: too many requests at once.
 * - `unreachable`: the service could not be reached: its name is not there, or its certificate is
 *   not right.
 * - `private`: the name points somewhere that is not on the internet: this computer or its network,
 *   or the made-up address of a proxy program.
 * - `proxy`: the proxy that `HTTPS_PROXY` names did not take the request on.
 * - `timeout`: the service took too long.
 * - `redirect`: the service sent the request elsewhere, which the relay does not follow.
 * - `failed`: anything else.
 * - `stopped`: the server on this computer is not there any more. Only `relayFetch` says so.
 */
export const RELAY_REFUSALS = [
  "forbidden",
  "badTarget",
  "notChosen",
  "method",
  "tooLarge",
  "busy",
  "unreachable",
  "private",
  "proxy",
  "timeout",
  "redirect",
  "failed",
  "stopped",
] as const;

export type RelayRefusal = (typeof RELAY_REFUSALS)[number];

const MARK = "aq-relay:";

/**
 * What the relay answers in place of the service: JSON that the library of every service shows in
 * its error, with `aq-relay:<why>` in the message so that the editor can tell it from the service.
 */
export const relayRefusalBody = (why: RelayRefusal, details: string) => ({
  error: { type: "aq_relay", code: why, message: `${MARK}${why} ${details}` },
});

/** Why the relay did not pass a request on, as an error about it says, if it was the relay. */
export function relayRefusalIn(text: string): RelayRefusal | undefined {
  const said = new RegExp(`${MARK}([A-Za-z]+)`).exec(text)?.[1];
  return RELAY_REFUSALS.find((why) => why === said);
}

/** What the answers of `relayFetch` have for a refusal: nothing takes it for a trouble that passes. */
export const RELAY_REFUSED_STATUS = 421;

/**
 * `fetch` for a service through the relay: takes the URLs of the service itself, and answers as the
 * service does. Where the relay did not get there, or is gone, the answer says so in words of its
 * own (`relayRefusalIn`). `own` is an address that people gave, of no service the editor knows.
 */
export function relayFetch(
  relay: AiRelay,
  own: boolean,
  send: typeof fetch = (...given) => globalThis.fetch(...given),
): typeof fetch {
  const refused = (body: BodyInit) =>
    new Response(body, {
      status: RELAY_REFUSED_STATUS,
      headers: { "content-type": "application/json" },
    });
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const site = relay.addressOf(url.origin);
    if (site === undefined)
      return refused(JSON.stringify(relayRefusalBody("badTarget", `not for the relay`)));
    const headers = new Headers({ ...relay.headers, ...(own && relay.ownHeaders) });
    const given = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    for (const [name, value] of given) headers.set(`${relay.passPrefix}${name}`, value);
    let answer: Response;
    try {
      answer = await send(`${site}${url.pathname}${url.search}`, {
        ...init,
        headers,
        redirect: "error",
      });
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      // The relay answers whatever happens to the service: without an answer it is gone.
      return refused(JSON.stringify(relayRefusalBody("stopped", "fetch failed")));
    }
    if (answer.ok) return answer;
    const said = await answer.clone().text();
    const why = relayRefusalIn(said);
    // Too many at once passes by itself, as its status says.
    return why === undefined || why === "busy" ? answer : refused(said);
  };
}
