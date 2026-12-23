import { TEMPLATE_PICTURES } from "@animaquill/scene-kit/pictures";
import { useState } from "react";
import styles from "./TemplatePicture.module.css";

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface TemplatePictureProps {
  readonly id: string;
  /** As an upright project has it. */
  readonly tall: boolean;
  /** It moves, which is only then loaded. */
  readonly playing?: boolean;
}

/** What a template looks like, and how it moves while it is playing. */
export default function TemplatePicture({ id, tall, playing = false }: TemplatePictureProps) {
  const [moves, setMoves] = useState(false);
  const picture = TEMPLATE_PICTURES[id]?.[tall ? "tall" : "wide"];
  if (!picture) return null;
  const plays = playing && !reducedMotion();
  if (!plays && moves) setMoves(false);
  return (
    <span className={styles.picture} aria-hidden>
      <img src={picture.cover} alt="" draggable={false} />
      {plays && (
        <video
          src={picture.motion}
          data-moves={moves || undefined}
          autoPlay
          loop
          muted
          playsInline
          draggable={false}
          // The still one is there until then: starting must not flash.
          onPlaying={() => setMoves(true)}
        />
      )}
    </span>
  );
}
