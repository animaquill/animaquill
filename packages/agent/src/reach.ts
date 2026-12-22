import type { ServiceConfig } from "./ai-settings.ts";
import type { Relayed } from "./pi.ts";
import { BUILT_IN_HOSTS, kindOf, type Route } from "./services.ts";

/** What `reachOf` needs of the relay of `npx animaquill`: `AiRelay` of the host is one. */
export interface ServiceRelay {
  addressOf(baseUrl: string): string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  /** What goes along as well for an address people gave and chose the relay for. */
  readonly ownHeaders: Readonly<Record<string, string>>;
  /** What the relay takes people's own headers by, see `Relayed.passPrefix`. */
  readonly passPrefix: string;
}

/** How requests get to a service from this page. */
export type Reach =
  | { readonly via: "direct" }
  | { readonly via: "relay"; readonly relay: Relayed }
  /**
   * They do not. `needs-local`: it goes through the relay of `npx animaquill`, and this page is of
   * another site, which has none. `address`: the relay does not go to this address, only to https
   * ones with a name.
   */
  | { readonly via: "none"; readonly why: "needs-local" | "address" };

const hostOf = (address: string): string | undefined => {
  try {
    return new URL(address).hostname;
  } catch {
    return undefined;
  }
};

/**
 * Which way a service goes: as people chose, or else through the relay where its kind lets no web
 * page read its answers. One of such a kind at another address, as a gateway of a company, goes
 * straight: nothing says that address does not let pages in.
 */
export function routeOf({
  kind,
  baseUrl,
  route,
}: Pick<ServiceConfig, "kind" | "baseUrl" | "route">): Route {
  if (route !== undefined) return route;
  const known = kindOf(kind);
  return known?.blocksBrowsers === true && hostOf(baseUrl) === hostOf(known.baseUrl)
    ? "relay"
    : "direct";
}

/** How requests get to a service, with the relay this page has, if it has one. */
export function reachOf(
  service: Pick<ServiceConfig, "kind" | "baseUrl" | "route">,
  relay: ServiceRelay | undefined,
): Reach {
  if (routeOf(service) === "direct") return { via: "direct" };
  if (!relay) return { via: "none", why: "needs-local" };
  const baseUrl = relay.addressOf(service.baseUrl);
  if (baseUrl === undefined) return { via: "none", why: "address" };
  const own = !BUILT_IN_HOSTS.has(hostOf(service.baseUrl) ?? "");
  return {
    via: "relay",
    relay: {
      baseUrl,
      headers: { ...relay.headers, ...(own && relay.ownHeaders) },
      passPrefix: relay.passPrefix,
    },
  };
}
