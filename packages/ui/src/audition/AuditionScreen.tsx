import { useEffect, useRef } from "react";
import { useSession, useWorkbench } from "../app/context.ts";
import { projectKeyOf } from "../workbench/session.ts";
import type { AuditionPlayer } from "./player.ts";
import { ScreenLink } from "./screen-link.ts";
import styles from "./AuditionScreen.module.css";

/** Without a place in the page yet, or anything in it. */
function newFrame(): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.className = styles.screen ?? "";
  frame.title = "";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.dataset["compositor"] = "audition";
  // No same-origin: what runs there has no way into the editor.
  frame.setAttribute("sandbox", "allow-scripts");
  return frame;
}

/**
 * The picture of something that plays on its own: a compositor of its own over what stands there
 * until its first picture comes. Nothing of it takes the mouse or the keyboard.
 */
export function AuditionScreen({ player }: { readonly player: AuditionPlayer }) {
  const workbench = useWorkbench();
  const { store } = useSession();
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const place = holder.current;
    if (!place || !store) return;
    const files = workbench.projects.media(projectKeyOf(store));
    return workbench.preview.process.keep(() => {
      const frame = newFrame();
      const link = new ScreenLink({
        frame,
        setup: workbench.sceneSetup(),
        plan: player.plan,
        media: (hash) => files.get(hash),
        standIn: (hash) => workbench.proxies?.standInFor(hash),
        onRetired: (origin) => workbench.preview.noteRetired(origin),
        onShown: () => (frame.dataset["shown"] = ""),
      });
      const detach = player.attach(link);
      // The compositor says hello once it has loaded, so the link has to listen first.
      frame.src = workbench.compositorUrl;
      place.append(frame);
      return () => {
        detach();
        link.dispose();
        frame.remove();
      };
    });
  }, [player, store, workbench]);

  return <div ref={holder} className={styles.holder} />;
}
