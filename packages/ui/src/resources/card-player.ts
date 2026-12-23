import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { AuditionPlayer } from "../audition/player.ts";
import type { CardAuditions } from "./card-audition.ts";
import type { Progress } from "./ProjectIcon.tsx";

const noSubscription = () => () => {};

/**
 * What plays on a card, and how far it is, where people are on that card. One can be in the list
 * twice, also among what was used lately: it plays where the pointer or the keyboard is, and once
 * they went on to another card, or this one went, nothing plays where nobody sees it.
 */
export function useCardPlayer(
  auditions: Pick<CardAuditions, "subscribe" | "getSnapshot" | "left"> | undefined,
  resource: string,
  pointed: boolean,
  focused: boolean | undefined,
): { readonly player: AuditionPlayer | undefined; readonly progress: Progress | undefined } {
  const player = useSyncExternalStore(auditions?.subscribe ?? noSubscription, () => {
    const card = auditions?.getSnapshot();
    if (card?.resource !== resource) return undefined;
    return (card.by === "pointer" ? pointed : focused) ? card.player : undefined;
  });
  useEffect(() => {
    if (player) return () => auditions?.left(player);
    return undefined;
  }, [auditions, player]);
  const progress = useMemo(
    (): Progress | undefined =>
      player && {
        subscribe: player.subscribeTime,
        share: () => player.seconds / player.plan.seconds,
      },
    [player],
  );
  return { player, progress };
}
