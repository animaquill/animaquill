import { Folder, HardDrive } from "lucide-react";
import type { CardKind } from "../start/cards.ts";

/**
 * The sign of where a project is, the same on the start page and in the status bar: a folder for a
 * project folder, a drive for a project that is only in this browser.
 */
export function PlaceIcon({
  place,
  size = 14,
  className,
  label,
}: {
  readonly place: CardKind;
  readonly size?: number;
  readonly className?: string | undefined;
  /** What it says to whatever reads the page: none where the words next to it say it. */
  readonly label?: string;
}) {
  const Icon = place === "folder" ? Folder : HardDrive;
  return (
    <Icon
      size={size}
      {...(className !== undefined && { className })}
      data-place={place}
      {...(label === undefined
        ? { "aria-hidden": true as const }
        : { role: "img", "aria-label": label })}
    />
  );
}
