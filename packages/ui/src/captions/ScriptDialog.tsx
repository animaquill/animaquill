import { captionsOf, isBilingualScript, readingTime } from "@animaquill/core";
import { ZERO, add, fromSeconds, toSeconds, type Rational } from "@animaquill/schema";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../parts/Button.tsx";
import { Dialog } from "../parts/Dialog.tsx";
import { NumberField } from "../parts/NumberField.tsx";
import { plainScale } from "../parts/number-entry.ts";
import { Segmented } from "../parts/Segmented.tsx";
import type { TimelineEditor } from "../timeline/editor.ts";
import { formatTimecode, frameAt, frameTime } from "../timeline/frames.ts";
import type { CaptionEditor } from "./editor.ts";
import type { CaptionFiles } from "./files.ts";
import styles from "./ScriptDialog.module.css";

/** Where it goes: between the marks, over the whole timeline, or on from the playhead. */
type Stretch = "marked" | "all" | "playhead";

const FEWEST = 4;
const MOST = 60;

/** A script that people paste or type becomes captions, over a stretch of the timeline. */
export function ScriptDialog({
  text: given,
  editor,
  files,
  timeline,
  onClose,
}: {
  readonly text: string;
  readonly editor: CaptionEditor;
  readonly files: CaptionFiles;
  readonly timeline: TimelineEditor;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(given === "" ? files.script : given);
  const { model } = timeline;
  const format = model && files.format;
  const [most, setMost] = useState(format && format.height > format.width ? 14 : 18);
  const marked = timeline.hasMarks ? timeline.markedRange : undefined;
  const end = model ? model.duration : 0;
  const [chosen, setChosen] = useState<Stretch>(marked ? "marked" : end > 0 ? "all" : "playhead");
  const [over, setOver] = useState<"beside" | "replace">("beside");
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const late = useDeferredValue(text);
  const [together, setTogether] = useState(true);
  /** Every other line looks like the one before it in another language. */
  const pairs = useMemo(() => isBilingualScript(late), [late]);
  const bilingual = pairs && together;
  const lines = useMemo(
    () => (late.trim() === "" ? [] : captionsOf(late, most, bilingual)),
    [late, most, bilingual],
  );

  if (!model) return null;
  const now = frameTime(timeline.frame, model.rate);
  const read = lines.reduce<Rational>((sum, line) => add(sum, readingTime(line.text)), ZERO);
  const span =
    chosen === "marked" && marked
      ? marked
      : chosen === "all" && end > 0
        ? { from: ZERO, to: fromSeconds(end) }
        : { from: now, to: add(now, read) };
  const inTheWay = lines.length === 0 ? 0 : editor.within(span).length;
  const time = (moment: Rational) =>
    formatTimecode(frameAt(toSeconds(moment), model.rate), model.rate);

  const close = () => {
    files.keepScript(text);
    onClose();
  };
  const make = async () => {
    if (text.trim() === "" || busy) return;
    setBusy(true);
    const isPairs = isBilingualScript(text) && together;
    const made = await files.spread({ text, ...span, maxChars: most, bilingual: isPairs, over });
    setBusy(false);
    if (!made) return;
    files.keepScript("");
    onClose();
  };

  return (
    <Dialog
      title={t("captions.script.title")}
      wide
      outside={false}
      focus={area}
      onDismiss={close}
      foot={
        lines.length > 0 &&
        t("captions.script.result", {
          count: lines.length,
          from: time(span.from),
          to: time(span.to),
        })
      }
      buttons={
        <>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button kind="primary" disabled={text.trim() === "" || busy} onClick={() => void make()}>
            {t("captions.script.make")}
          </Button>
        </>
      }
    >
      <textarea
        ref={area}
        className={styles.text}
        aria-label={t("captions.script.text")}
        placeholder={t("captions.script.hint")}
        value={text}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          void make();
        }}
      />
      <div className={styles.fields}>
        {(marked || end > 0) && (
          <>
            <span>{t("captions.script.where")}</span>
            <Segmented<Stretch>
              label={t("captions.script.where")}
              value={chosen}
              options={[
                ...(marked ? [{ id: "marked" as const, label: t("captions.script.marked") }] : []),
                ...(end > 0 ? [{ id: "all" as const, label: t("captions.script.all") }] : []),
                { id: "playhead", label: t("captions.script.playhead") },
              ]}
              onChange={setChosen}
            />
          </>
        )}
        {pairs && (
          <>
            <span>{t("captions.script.pairs")}</span>
            <Segmented<"together" | "apart">
              label={t("captions.script.pairs")}
              value={together ? "together" : "apart"}
              options={[
                { id: "together", label: t("captions.script.together") },
                { id: "apart", label: t("captions.script.apart") },
              ]}
              onChange={(how) => setTogether(how === "together")}
            />
          </>
        )}
        {/* Two languages stay together line by line: nothing gets cut. */}
        {!bilingual && <span>{t("captions.script.most")}</span>}
        {!bilingual && (
          <NumberField
            label={t("captions.script.most")}
            scale={plainScale({
              min: FEWEST,
              max: MOST,
              digits: 0,
              perPixel: 0.25,
              unit: t("captions.script.characters"),
            })}
            value={most}
            onPreview={(value) => setMost(Math.round(value))}
            onCommit={(value) => setMost(Math.round(value))}
          />
        )}
        {inTheWay > 0 && (
          <>
            <span>{t("captions.script.there", { count: inTheWay })}</span>
            <Segmented<"beside" | "replace">
              label={t("captions.script.there", { count: inTheWay })}
              value={over}
              options={[
                { id: "beside", label: t("captions.script.beside") },
                { id: "replace", label: t("captions.script.replace") },
              ]}
              onChange={setOver}
            />
          </>
        )}
      </div>
    </Dialog>
  );
}
