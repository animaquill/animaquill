import {
  BUILT_IN_HOSTS,
  kindOf,
  plainFetch,
  webPageAnswer,
  withoutChatter,
  type ServiceConfig,
} from "@animaquill/agent";
import {
  RELAY_REFUSED_STATUS,
  relayFetch,
  relayRefusalIn,
  type AiRelay,
  type RelayRefusal,
} from "@animaquill/host";

/** Whether a service lets no page read its answers, at the address it has: only the relay helps. */
export function blocksBrowsers(service: Pick<ServiceConfig, "kind" | "baseUrl">): boolean {
  const kind = kindOf(service.kind);
  return kind?.blocksBrowsers === true && service.baseUrl === kind.baseUrl;
}

/**
 * Why a request did not get to a service over this computer, as an error about it says, if that was
 * why: the server on this computer is gone (`stopped`), the proxy program of these people is not
 * the way it goes (`proxy`), the service was not to be reached (`failed`), or the relay does not
 * take it (`refused`).
 */
export type RelayTrouble = "stopped" | "proxy" | "failed" | "refused";

const TROUBLES: Partial<Readonly<Record<RelayRefusal, RelayTrouble>>> = {
  stopped: "stopped",
  proxy: "proxy",
  private: "proxy",
  unreachable: "failed",
  timeout: "failed",
  redirect: "failed",
  busy: "failed",
  failed: "failed",
};

export function relayTroubleIn(text: string): RelayTrouble | undefined {
  const why = relayRefusalIn(text);
  return why && (TROUBLES[why] ?? "refused");
}

/** The addresses only the relay got to, on this page: they are asked that way from then on. */
const over = new Set<string>();

/**
 * How requests to a service go out, where this page has a relay (`npx animaquill`) that goes to its
 * address: nothing where it has none. Straight is what goes with the settings of people's network,
 * so only a service known to answer no page goes through the relay at once; any other, such as
 * people's own gateway, once the page itself could not read its answer. Where that way got no
 * answer either, what the page saw is what went wrong; but of a service that hides from pages why
 * it refuses a key, it tells that the key was not why.
 */
export function fetchOf(
  relay: AiRelay | undefined,
  service: Pick<ServiceConfig, "kind" | "baseUrl">,
): typeof fetch | undefined {
  const { baseUrl } = service;
  if (relay?.addressOf(baseUrl) === undefined) return undefined;
  const own = !BUILT_IN_HOSTS.has(new URL(baseUrl).hostname);
  const send = withoutChatter(relayFetch(relay, own));
  const there: typeof fetch = async (input, init) => {
    const answer = await send(input, init);
    // The relay gives what no library of a service reads, as a web page, as bytes only.
    const type = answer.headers.get("content-type") ?? "";
    return answer.ok && type.startsWith("application/octet-stream") ? webPageAnswer() : answer;
  };
  if (blocksBrowsers(service)) return there;
  const kind = kindOf(service.kind);
  const hides = kind?.hidesRefusal === true && kind.baseUrl === baseUrl;
  return async (input, init) => {
    if (over.has(baseUrl)) return there(input, init);
    try {
      return await plainFetch(input, init);
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      const answer = await there(input, init);
      if (answer.status === RELAY_REFUSED_STATUS) {
        const why = relayTroubleIn(await answer.clone().text());
        if (hides && (why === "failed" || why === "proxy")) return answer;
        if (why !== undefined) throw error;
      }
      if (answer.ok) over.add(baseUrl);
      return answer;
    }
  };
}
