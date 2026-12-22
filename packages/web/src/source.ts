/**
 * Where the source of the running editor is. The AGPL asks a site that changed the editor to offer
 * its people the source of what it runs: a build of one's own says where with `AQ_SOURCE_URL`, and
 * the page has a link to it.
 */

/** The repository the editor comes from. */
export const OFFICIAL_SOURCE = "https://github.com/animaquill/animaquill";

/**
 * The address for the page, for a build of a version. A repository on GitHub becomes the page of the
 * version's tag, where the version is a released one. Any other address stays as it is given, with
 * `{version}` in it replaced: hosts of Git differ in where they show a tag.
 */
export function sourceOf(given: string | undefined, version: string): string {
  const address = (given?.trim() || OFFICIAL_SOURCE).replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error(`AQ_SOURCE_URL is not an address: ${address}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error(`AQ_SOURCE_URL has to be a web address: ${address}`);
  if (address.includes("{version}"))
    return address.replaceAll("{version}", encodeURIComponent(version));
  const isRepository = url.hostname === "github.com" && /^\/[^/]+\/[^/]+$/.test(url.pathname);
  return isRepository && /^\d+\.\d+\.\d+$/.test(version) && version !== "0.0.0"
    ? `${address.replace(/\.git$/, "")}/tree/v${version}`
    : address;
}
