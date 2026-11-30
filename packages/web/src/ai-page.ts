import { showStatus, startAiWorkbench } from "@animaquill/ui";
import { aiPageHost, aiPageWho } from "./online/ai-page-host.ts";
import { COMPOSITOR_PAGE, type Sites } from "./sites.ts";

/**
 * The page of a workroom of cloud AI, `/ai` of the editor's site: no parameter in its address, as
 * the grant says which workroom it is. What runs it (the keeper) opens it, waits for
 * `aqAiPage` on the page, and hands it the grant with `aqAiPage.grant(…)` in the page's own frame
 * (through DevTools); the page keeps it in this module only, in no storage, and the frames of
 * scenes and of the compositor, which are other sites, never see it. `aqAiPage.ping()` says it is
 * there.
 */

export interface AiPageSite {
  readonly root: HTMLElement;
  readonly sites: Sites;
  readonly version: string;
}

/** What the keeper finds on the page. */
interface AiPageHandle {
  /** Hands the page its grant, once: true where it took it. */
  grant(grant: string): boolean;
  /** Whether the page answers, and goes on. */
  ping(): boolean;
}

declare global {
  // oxlint-disable-next-line no-var -- what the keeper reaches on the page
  var aqAiPage: AiPageHandle | undefined;
}

export function startAiPage({ root, sites, version }: AiPageSite): void {
  let taken = false;
  let session: Awaited<ReturnType<typeof startAiWorkbench>> | undefined;
  const say = (text: string) => {
    root.textContent = text;
  };
  say("等待看护进程交来工作间的令牌");
  const start = async (grant: string) => {
    const who = await aiPageWho(grant);
    const host = aiPageHost({ grant, editor: sites.editor, who });
    session = await startAiWorkbench({
      host,
      grant,
      version,
      compositorUrl: `${sites.compositor}${COMPOSITOR_PAGE}`,
      sceneOrigins: sites.scenes,
    });
    showStatus(root, session);
  };
  globalThis.aqAiPage = {
    grant(grant) {
      if (taken || typeof grant !== "string" || !/^aqw_[A-Za-z0-9_-]{43}$/.test(grant))
        return false;
      taken = true;
      start(grant).catch((error: unknown) => {
        console.error("The page of cloud AI did not start", error);
        say(`没有启动：${(error as Error).message}`);
      });
      return true;
    },
    ping: () => session?.ping() ?? true,
  };
}
