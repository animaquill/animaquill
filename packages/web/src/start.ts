import { startApp } from "@animaquill/ui";
import { COMPOSITOR_PAGE, type Sites } from "./sites.ts";

/** What a deployment of the editor as a web app is made of. */
export interface EditorSite {
  /** Where the editor goes in the page. */
  readonly root: HTMLElement;
  readonly sites: Sites;
  /** Shown in the status bar, so that a report can say which build it is about. */
  readonly version: string;
}

/** Starts the editor as the page of a web app. */
export async function startEditor({ root, sites, version }: EditorSite): Promise<void> {
  // Installed as an app, the browser keeps the folders people opened allowed. Nothing depends on
  // it: a page that cannot have it works the same.
  navigator.serviceWorker?.register("/sw.js").catch((error: unknown) => {
    console.warn("The editor cannot be installed as an app here", error);
  });
  await startApp(root, {
    version,
    compositorUrl: `${sites.compositor}${COMPOSITOR_PAGE}`,
    sceneOrigins: sites.scenes,
  });
}
