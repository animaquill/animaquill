import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { ColorBubble, ColorField } from "./ColorPicker.tsx";

/** The color of clips that are only a color: what shows while people pick, and one step after. */
function useClipColor(clips: readonly string[]) {
  const { timeline } = useWorkbench();
  const { model } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const colors = new Set(
    clips.flatMap((id) => {
      const source = model?.boxes.get(id)?.clip.source;
      return source?.kind === "color" ? [String(source.color)] : [];
    }),
  );
  const [color] = colors;
  return {
    mixed: colors.size > 1,
    value: colors.size === 1 ? color : undefined,
    onPreview: (next: string) => timeline.showClipColor(clips, next),
    onCommit: (next: string) => {
      timeline.setClipColor(clips, next);
    },
    onCancel: () => timeline.showClipColor([], undefined),
  };
}

export function ClipColorField(props: {
  readonly clips: readonly string[];
  readonly readOnly: boolean;
}) {
  const { t } = useTranslation();
  const { mixed, ...color } = useClipColor(props.clips);
  return (
    <ColorField
      label={t("color.name")}
      placeholder={mixed ? t("property.mixed") : ""}
      readOnly={props.readOnly}
      {...color}
    />
  );
}

export function ClipColorBubble(props: {
  readonly clips: readonly string[];
  readonly anchor: DOMRect;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { mixed: _mixed, ...color } = useClipColor(props.clips);
  return (
    <ColorBubble label={t("color.name")} anchor={props.anchor} onClose={props.onClose} {...color} />
  );
}
