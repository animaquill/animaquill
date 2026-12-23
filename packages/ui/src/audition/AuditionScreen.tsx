import { useEffect, useRef, useState } from "react";
import { useSession, useWorkbench } from "../app/context.ts";
import { projectKeyOf } from "../workbench/session.ts";
import type { AuditionPlayer } from "./player.ts";
import { ScreenLink } from "./screen-link.ts";
import styles from "./AuditionScreen.module.css";

/**
 * The picture of something that plays on its own: a compositor of its own over what stands there
 * until its first picture comes. Nothing of it takes the mouse or the keyboard.
 */
export function AuditionScreen({ player }: { readonly player: AuditionPlayer }) {
  const workbench = useWorkbench();
  const { store } = useSession();
  const frame = useRef<HTMLIFrameElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!element || !store) return;
    const files = workbench.projects.media(projectKeyOf(store));
    const link = new ScreenLink({
      frame: element,
      setup: workbench.sceneSetup(),
      plan: player.plan,
      media: (hash) => files.get(hash),
      standIn: (hash) => workbench.proxies?.standInFor(hash),
      onRetired: (origin) => workbench.preview.noteRetired(origin),
      onShown: () => setShown(true),
    });
    const detach = player.attach(link);
    // The compositor says hello once it has loaded, so the link has to listen first.
    element.src = workbench.compositorUrl;
    return () => {
      detach();
      link.dispose();
    };
  }, [player, store, workbench]);

  return (
    <iframe
      ref={frame}
      className={styles.screen}
      title=""
      aria-hidden
      data-compositor="audition"
      data-shown={shown ? "" : undefined}
      // No same-origin: what runs there has no way into the editor.
      sandbox="allow-scripts"
      tabIndex={-1}
    />
  );
}
