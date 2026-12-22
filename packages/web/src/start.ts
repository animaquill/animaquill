import { startApp } from "@animaquill/ui";
import { COMPOSITOR_PAGE, type Sites } from "./sites.ts";

/** What a deployment of the editor as a web app is made of. */
export interface EditorSite {
  /** Where the editor goes in the page. */
  readonly root: HTMLElement;
  readonly sites: Sites;
  /** Shown in the status bar, so that a report can say which build it is about. */
  readonly version: string;
  /** Where the source of this build is, see `sourceOf`: the page links to it, as the AGPL asks. */
  readonly source: string;
}

/** Starts the editor as the page of a web app. */
export async function startEditor({ root, sites, version, source }: EditorSite): Promise<void> {
  // Installed as an app, the browser keeps the folders people opened allowed. Nothing depends on
  // it: a page that cannot have it works the same.
  navigator.serviceWorker?.register("/sw.js").catch((error: unknown) => {
    console.warn("The editor cannot be installed as an app here", error);
  });
  await startApp(root, {
    version,
    source,
    compositorUrl: `${sites.compositor}${COMPOSITOR_PAGE}`,
    sceneOrigins: sites.scenes,
  });
}
