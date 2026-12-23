import { FileQuestion } from "lucide-react";
import { createContext, useContext, useSyncExternalStore } from "react";
import { useWorkbench } from "../app/context.ts";
import { AuditionScreen } from "../audition/AuditionScreen.tsx";
import type { CardAuditions } from "./card-audition.ts";
import { useCardPlayer } from "./card-player.ts";
import { ProjectIcon } from "./ProjectIcon.tsx";
import type { ResourceIconProps } from "./ResourceBrowser.tsx";
import { as, type ResourceItem } from "./catalog.ts";

export const CardAudition = createContext<CardAuditions | undefined>(undefined);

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
  const { player: here, progress } = useCardPlayer(auditions, resource.id, pointed, focused);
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
