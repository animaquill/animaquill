import { FileQuestion } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { useWorkbench } from "../app/context.ts";
import { AuditionScreen } from "../audition/AuditionScreen.tsx";
import type { CardAuditions } from "./card-audition.ts";
import { ProjectIcon, type Progress } from "./ProjectIcon.tsx";
import type { ResourceIconProps } from "./ResourceBrowser.tsx";
import { as, type ResourceItem } from "./catalog.ts";

export const CardAudition = createContext<CardAuditions | undefined>(undefined);

const noSubscription = () => () => {};

/**
 * The picture of a card in the assets tab, which plays where it is: a video and a scene in a
 * compositor of their own over it, and a sound with a line that goes along its waveform.
 */
export function CardPicture({
  resource,
  playing: pointed,
  focused,
}: ResourceIconProps<ResourceItem>) {
  const { sourceMarks } = useWorkbench();
  const auditions = useContext(CardAudition);
  const { data, length } = resource;
  const asset = data.kind === "project" && data.item.kind === "asset" ? data.item.id : "";
  const marks = useSyncExternalStore(sourceMarks.subscribe, () => sourceMarks.of(asset));
  // One can be in the list twice, also among what was used lately: it plays where people are.
  const here = useSyncExternalStore(auditions?.subscribe ?? noSubscription, () => {
    const card = auditions?.getSnapshot();
    if (card?.resource !== resource.id) return undefined;
    return (card.by === "pointer" ? pointed : focused) ? card.player : undefined;
  });
  // People went on to another card, or this one went: nothing plays where nobody sees it.
  useEffect(() => {
    if (here) return () => auditions?.left(here);
    return undefined;
  }, [auditions, here]);
  const progress = useMemo(
    (): Progress | undefined =>
      here && {
        subscribe: here.subscribeTime,
        share: () => here.seconds / here.plan.seconds,
      },
    [here],
  );
  if (data.kind !== "project") return <FileQuestion size={24} aria-hidden />;
  const marked = length !== undefined && (marks.in !== undefined || marks.out !== undefined);
  return (
    <>
      <ProjectIcon resource={as(resource, data.item)} playing={pointed} progress={progress}>
        {here?.plan.picture && <AuditionScreen player={here} />}
      </ProjectIcon>
      {marked && (
        <span
          data-testid="marked"
          style={{
            position: "absolute",
            bottom: 0,
            left: `${((marks.in ?? 0) / length) * 100}%`,
            width: `${(((marks.out ?? length) - (marks.in ?? 0)) / length) * 100}%`,
            height: 2,
            background: "var(--aq-on-picture)",
          }}
        />
      )}
    </>
  );
}
