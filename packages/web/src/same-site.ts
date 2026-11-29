import { parse } from "tldts";
import type { Sites } from "./sites.ts";

/**
 * Whether what projects run is on the same site as the editor, as browsers count sites: by the
 * registrable domain of each name (the public suffix list, its private part too, as browsers keep
 * cookies by it), or for an address or a name of one label, by that itself. Ports and schemes do
 * not make sites of their own here. Origins of their own keep the storage of the editor from the
 * scenes and the compositor; on the same site, though, a scene may write cookies the editor's site
 * is sent (for its whole domain), and browsers take what it sends the editor for a request of the
 * same site, which `SameSite` cookies go with. Only for the server: it brings the public suffix list.
 */

/** The site of an origin, as above: its registrable domain, or its name where it has none. */
export function siteOf(origin: string): string {
  const { hostname } = new URL(origin);
  const name = hostname.replace(/^\[|\]$/g, "");
  const parsed = parse(name, { allowPrivateDomains: true });
  if (parsed.isIp) return name;
  return parsed.domain ?? name;
}

/** What of the compositor and the scenes is on the site of the editor, and which site that is. */
export interface SameSite {
  /** The site they share with the editor, such as `example.com`. */
  readonly site: string;
  /** Those of them on it, by origin: the compositor's first, where it is one. */
  readonly origins: readonly string[];
}

/** Undefined where neither the compositor nor any scene is on the editor's site. */
export function sameSiteAsEditor(sites: Sites): SameSite | undefined {
  const editor = siteOf(sites.editor);
  const origins = [sites.compositor, ...sites.scenes].filter((origin) => siteOf(origin) === editor);
  return origins.length > 0 ? { site: editor, origins } : undefined;
}
