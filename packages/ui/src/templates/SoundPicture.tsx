import { soundPeaks } from "@animaquill/scene-kit/pictures";
import { useMemo } from "react";
import { Waveform, type Progress } from "../resources/ProjectIcon.tsx";
import type { SoundChoice } from "./sound-templates.ts";

/** What music or an effect looks like, and where it is while it plays. */
export default function SoundPicture({
  of: { template, choice, seconds },
  progress,
}: {
  readonly of: SoundChoice;
  readonly progress: Progress | undefined;
}) {
  const peaks = useMemo(() => soundPeaks(template.id, choice), [template, choice]);
  if (!peaks) return null;
  const kind = seconds === undefined ? "music" : "sfx";
  return <Waveform peaks={peaks} progress={progress} kind={kind} />;
}
