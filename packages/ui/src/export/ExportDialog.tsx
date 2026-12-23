import type { OutputFit, Size } from "@animaquill/core";
import { ChevronRight, Plus, TriangleAlert, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import host from "../app/DialogHost.module.css";
import { formatTimecode } from "../timeline/frames.ts";
import type { DialogRequest } from "../workbench/dialogs.ts";
import {
  containerName,
  isRate,
  lengthText,
  MAX_MEGABITS,
  MIN_MEGABITS,
  rateOf,
  ratesFor,
  sizeText,
  type PlaceId,
} from "./choice.ts";
import { bitrateFor, QUALITIES } from "./codecs.ts";
import { drawOutput, sizeIn } from "./preview-draw.ts";
import type { ExportSetup } from "./setup.ts";
import styles from "./ExportDialog.module.css";

type ExportRequestShown = Extract<DialogRequest, { kind: "export" }>;

const PLAIN = { interpolation: { escapeValue: false } };
/** The preview is at most this large on the page, and drawn with twice the pixels. */
const STAGE: Size = { width: 376, height: 236 };
const SHARP = 2;
const COVER: Size = { width: 72, height: 40 };
const FITS: readonly OutputFit[] = ["crop", "bars", "blur"];

/** Where a video of a shape goes, as people know the places. */
function audienceOf({ width, height }: Size): "wide" | "square" | "portrait" | "tall" {
  const ratio = width / height;
  if (ratio > 1.2) return "wide";
  if (ratio > 0.85) return "square";
  return ratio > 0.65 ? "portrait" : "tall";
}

/** The shape of an output, drawn small. */
function Shape({ shape }: { readonly shape: Size }) {
  const { width, height } = sizeIn(shape, { width: 34, height: 26 });
  return (
    <span className={styles.shapeBox} aria-hidden="true">
      <span className={styles.shape} style={{ width, height }} />
    </span>
  );
}

/** What an output makes of the picture of the preview, or of the frame for the cover. */
function Output({
  setup,
  fit,
  box,
  className,
  of = "picture",
}: {
  readonly setup: ExportSetup;
  readonly of?: "picture" | "coverPicture";
  readonly fit: OutputFit;
  readonly box: Size;
  readonly className?: string | undefined;
}) {
  const { choice, [of]: picture } = useSyncExternalStore(setup.subscribe, setup.getSnapshot);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { width, height } = sizeIn(choice, box);
  useEffect(() => {
    if (!canvas.current || !picture) return;
    drawOutput(canvas.current, picture, { width: width * SHARP, height: height * SHARP }, fit);
  }, [picture, width, height, fit]);
  return (
    <canvas
      ref={canvas}
      className={className}
      style={{ width, height }}
      data-ready={picture !== undefined}
      aria-hidden="true"
    />
  );
}

/** The arrows go from one choice of a group to the next, and choose it. */
function step(event: KeyboardEvent<HTMLDivElement>): void {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  const options = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
  const now = options.indexOf(document.activeElement as HTMLElement);
  if (by === undefined || now < 0) return;
  event.preventDefault();
  const next = options[(now + by + options.length) % options.length];
  next?.focus();
  next?.click();
}

/**
 * Enter exports from wherever people are, as it does by itself in a field: a list that drops down
 * and a card that is chosen would keep it to themselves. A card that is not chosen gets chosen, and
 * other buttons do what they say.
 */
function submitOnEnter(event: KeyboardEvent<HTMLFormElement>): void {
  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.defaultPrevented) return;
  const from = event.target as HTMLElement;
  if (!from.matches("select, [role=radio][aria-checked=true]")) return;
  event.preventDefault();
  // Held down it would go on in what opens next.
  if (!event.repeat) event.currentTarget.requestSubmit();
}

/** The outputs with a name: one press each. The arrows go from one to the next. */
function Cards({ setup }: { readonly setup: ExportSetup }) {
  const { t } = useTranslation();
  const { card, presets, choice, canSave } = useSyncExternalStore(
    setup.subscribe,
    setup.getSnapshot,
  );
  const [naming, setNaming] = useState<string>();
  const several = setup.formats.length > 1;
  const shown = [
    ...setup.cards.map((each) => ({
      id: each.id,
      size: each as Size,
      label:
        each.preset === "project"
          ? several
            ? (setup.formats.find(({ id }) => id === each.format)?.name ?? "")
            : t("export.preset.project")
          : t(`export.preset.${each.preset}`),
      choose: () => setup.chooseCard(each),
      remove: undefined,
    })),
    ...presets.map((each) => ({
      id: each.id,
      size: each as Size,
      label: each.name,
      choose: () => setup.choosePreset(each),
      remove: () => void setup.removePreset(each.id),
    })),
  ];
  const isKnown = shown.some(({ id }) => id === card);
  const save = () => {
    const name = naming?.trim();
    if (name) void setup.addPreset(name.slice(0, 40));
    setNaming(undefined);
  };
  return (
    <div className={styles.cards}>
      <div
        className={styles.cardList}
        role="radiogroup"
        aria-label={t("export.setup.presets")}
        onKeyDown={step}
      >
        {shown.map(({ id, size, label, choose, remove }, index) => (
          <span key={id} className={styles.cardSlot}>
            <button
              type="button"
              role="radio"
              className={styles.card}
              aria-checked={id === card}
              tabIndex={id === card || (!isKnown && index === 0) ? 0 : -1}
              data-card={id}
              onClick={choose}
            >
              <Shape shape={size} />
              <span className={styles.cardName}>{label}</span>
              <span className={styles.cardSize}>{`${size.width}×${size.height}`}</span>
              <span className={styles.cardUse}>{t(`export.setup.use.${audienceOf(size)}`)}</span>
            </button>
            {remove && (
              <button
                type="button"
                className={styles.cardRemove}
                aria-label={t("export.setup.removePreset", { name: label, ...PLAIN })}
                onClick={remove}
              >
                <X size={11} />
              </button>
            )}
          </span>
        ))}
      </div>
      {canSave &&
        (naming === undefined ? (
          <button
            type="button"
            className={styles.addPreset}
            onClick={() => setNaming(`${choice.width}×${choice.height}`)}
          >
            <Plus size={13} />
            {t("export.setup.addPreset")}
          </button>
        ) : (
          <input
            className={styles.presetName}
            aria-label={t("export.setup.presetName")}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- it takes the place of the button that was pressed
            autoFocus
            value={naming}
            maxLength={40}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setNaming(event.target.value)}
            onBlur={save}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                save();
              } else if (event.key === "Escape") {
                // Only the name goes, not the dialog.
                event.preventDefault();
                event.stopPropagation();
                setNaming(undefined);
              }
            }}
          />
        ))}
    </div>
  );
}

function Preview({ setup }: { readonly setup: ExportSetup }) {
  const { t } = useTranslation();
  const { at, choice, picture } = useSyncExternalStore(setup.subscribe, setup.getSnapshot);
  const { from, to } = setup.reach;
  const { rate } = setup;
  const time = formatTimecode(Math.round(at * rate.fps), rate);
  return (
    <div className={styles.preview}>
      <div className={styles.stage}>
        <Output setup={setup} fit={choice.fit} box={STAGE} className={styles.picture} />
        {!picture && <span className={styles.waiting} />}
      </div>
      <div className={styles.scrub}>
        <input
          type="range"
          aria-label={t("export.setup.moment")}
          aria-valuetext={time}
          min={Math.round(from * rate.fps)}
          max={Math.max(Math.round(to * rate.fps), Math.round(from * rate.fps))}
          step={1}
          value={Math.round(at * rate.fps)}
          onChange={(event) => setup.seek(Number(event.target.value) / rate.fps)}
        />
        <span className={styles.time}>{time}</span>
      </div>
      {setup.changesShape && (
        <div
          className={styles.fits}
          role="radiogroup"
          aria-label={t("export.setup.fit")}
          onKeyDown={step}
        >
          {FITS.map((fit) => (
            <button
              key={fit}
              type="button"
              role="radio"
              aria-checked={choice.fit === fit}
              tabIndex={choice.fit === fit ? 0 : -1}
              className={styles.fit}
              data-fit={fit}
              onClick={() => setup.choose({ fit })}
            >
              <span className={styles.fitPicture}>
                <Output setup={setup} fit={fit} box={{ width: 96, height: 72 }} />
              </span>
              {t(`export.setup.fits.${fit}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A picture people chose for the cover, small. */
function CoverThumb({ image }: { readonly image: Blob }) {
  const show = useCallback(
    (element: HTMLImageElement) => {
      const url = URL.createObjectURL(image);
      element.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [image],
  );
  return <img className={styles.coverThumb} ref={show} alt="" />;
}

function Fields({ setup }: { readonly setup: ExportSetup }) {
  const { t } = useTranslation();
  const id = useId();
  const snapshot = useSyncExternalStore(setup.subscribe, setup.getSnapshot);
  const { choice, name, place, folder, range, encoding, cover, coverFile } = snapshot;
  const { rate } = setup;
  const time = (seconds: number) => formatTimecode(Math.round(seconds * rate.fps), rate);
  const ending = encoding ? `.${containerName(encoding.codec).toLowerCase()}` : "";
  const placeLabel = (each: PlaceId) => {
    if (each === "project") {
      return t("export.setup.place.project", { name: setup.projectFolder?.name ?? "", ...PLAIN });
    }
    if (each === "folder" && folder) return folder.name;
    return t(`export.setup.place.${each}`);
  };
  const isCustom = typeof choice.quality === "number";
  const megabits = (bits: number) => Number((bits / 1e6).toFixed(1));
  const standard = megabits(
    bitrateFor(
      { width: choice.width, height: choice.height, fps: rateOf(choice.fps) },
      typeof choice.quality === "string" ? choice.quality : "standard",
    ),
  );
  return (
    <div className={styles.fields}>
      <label htmlFor={`${id}-name`}>{t("export.setup.name")}</label>
      <span className={styles.name}>
        <input
          id={`${id}-name`}
          value={name}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setup.rename(event.target.value)}
        />
        <span className={styles.ending}>{ending}</span>
      </span>

      <label htmlFor={`${id}-place`}>{t("export.setup.placeLabel")}</label>
      <span className={styles.pair}>
        <select
          id={`${id}-place`}
          value={place}
          onChange={(event) => void setup.choosePlace(event.target.value as PlaceId)}
        >
          {setup.places.map((each) => (
            <option key={each} value={each}>
              {placeLabel(each)}
            </option>
          ))}
        </select>
        {place === "folder" && (
          <button type="button" className={styles.small} onClick={() => void setup.chooseFolder()}>
            {t("export.setup.changeFolder")}
          </button>
        )}
      </span>

      <label htmlFor={`${id}-size`}>{t("export.setup.resolution")}</label>
      <span className={styles.pair}>
        <select
          id={`${id}-size`}
          value={`${choice.width}x${choice.height}`}
          onChange={(event) => {
            const [width = 0, height = 0] = event.target.value.split("x").map(Number);
            setup.choose({ width, height });
          }}
        >
          {setup.resolutions.map(({ width, height }) => (
            <option key={`${width}x${height}`} value={`${width}x${height}`}>
              {`${width}×${height}`}
            </option>
          ))}
        </select>
        <select
          aria-label={t("export.setup.rate")}
          value={choice.fps}
          onChange={(event) =>
            isRate(event.target.value) && setup.choose({ fps: event.target.value })
          }
        >
          {ratesFor(setup.format.fps).map((fps) => (
            <option key={fps} value={fps}>
              {t("export.setup.fps", { fps: Number(rateOf(fps).toFixed(3)) })}
            </option>
          ))}
        </select>
      </span>

      <label htmlFor={`${id}-quality`}>{t("export.setup.quality")}</label>
      <span className={styles.pair}>
        <select
          id={`${id}-quality`}
          value={isCustom ? "custom" : choice.quality}
          onChange={({ target: { value } }) =>
            setup.choose({
              quality:
                QUALITIES.find((each) => each === value) ??
                Math.min(Math.max(standard, MIN_MEGABITS), MAX_MEGABITS),
            })
          }
        >
          {QUALITIES.toReversed().map((each) => (
            <option key={each} value={each}>
              {t(`export.setup.qualities.${each}`)}
            </option>
          ))}
          <option value="custom">{t("export.setup.qualities.custom")}</option>
        </select>
        {isCustom && (
          <span className={styles.rate}>
            <input
              type="number"
              aria-label={t("export.setup.bitrate")}
              min={MIN_MEGABITS}
              max={MAX_MEGABITS}
              step={0.5}
              value={choice.quality}
              onChange={(event) => {
                const quality = event.target.valueAsNumber;
                if (quality >= MIN_MEGABITS && quality <= MAX_MEGABITS) setup.choose({ quality });
              }}
            />
            Mbps
          </span>
        )}
      </span>

      <label htmlFor={`${id}-range`}>{t("export.setup.range")}</label>
      <select
        id={`${id}-range`}
        value={range.id}
        onChange={(event) => setup.chooseRange(event.target.value)}
      >
        {setup.ranges.map((each) => (
          <option key={each.id} value={each.id}>
            {t(`export.setup.ranges.${each.id}`, { from: time(each.from), to: time(each.to) })}
          </option>
        ))}
      </select>

      {setup.audible && (
        <>
          <span>{t("export.setup.sound")}</span>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={choice.loudness}
              onChange={(event) => setup.choose({ loudness: event.target.checked })}
            />
            {t("export.setup.loudness")}
          </label>
        </>
      )}

      <span>{t("export.setup.cover")}</span>
      <span className={styles.cover}>
        {cover?.kind === "image" && <CoverThumb image={cover.image} />}
        {cover?.kind === "frame" && (
          <button
            type="button"
            className={styles.coverFrame}
            title={t("export.setup.showCover")}
            onClick={() => setup.seek(cover.seconds)}
          >
            <Output setup={setup} of="coverPicture" fit={choice.fit} box={COVER} />
            {time(cover.seconds)}
          </button>
        )}
        {cover ? (
          <>
            <button
              type="button"
              className={styles.icon}
              aria-label={t("export.setup.dropCover")}
              onClick={() => setup.dropCover()}
            >
              <X size={13} />
            </button>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={coverFile}
                onChange={(event) => setup.set({ coverFile: event.target.checked })}
              />
              {t("export.setup.coverFile")}
            </label>
          </>
        ) : (
          <>
            <button type="button" className={styles.small} onClick={() => setup.coverFromFrame()}>
              {t("export.setup.coverFrame")}
            </button>
            {setup.canChooseImage && (
              <button
                type="button"
                className={styles.small}
                onClick={() => void setup.coverFromImage()}
              >
                {t("export.setup.coverImage")}
              </button>
            )}
          </>
        )}
      </span>
    </div>
  );
}

/** What few people need: how it is encoded, and where it goes on meanwhile. */
function More({ setup }: { readonly setup: ExportSetup }) {
  const { t } = useTranslation();
  const { encoding, sound, ownWindow, retryCard } = useSyncExternalStore(
    setup.subscribe,
    setup.getSnapshot,
  );
  return (
    <div className={styles.more} id="export-more">
      {encoding && (
        <p>
          {[
            t(`export.setup.encoder.${encoding.acceleration}`),
            t("export.setup.most", { megabits: ((encoding.config.bitrate ?? 0) / 1e6).toFixed(1) }),
            ...(sound
              ? [
                  t("export.setup.soundRate", {
                    codec: t(`export.video.codecName.${sound.codec}`),
                    kilobits: Math.round((sound.config.bitrate ?? 0) / 1000),
                  }),
                ]
              : []),
          ].join(" · ")}
        </p>
      )}
      {setup.windows && setup.waiting === 0 && (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={ownWindow}
            onChange={(event) => setup.set({ ownWindow: event.target.checked })}
          />
          {t("export.setup.ownWindow")}
        </label>
      )}
      {setup.cardFailed && (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={retryCard}
            onChange={(event) => setup.retryCard(event.target.checked)}
          />
          {t("export.setup.retryCard")}
        </label>
      )}
    </div>
  );
}

export function ExportDialog({ request }: { readonly request: ExportRequestShown }) {
  const { dialogs } = useWorkbench();
  const { t } = useTranslation();
  const { setup } = request;
  const { encoding, sound, choice, size, issue, moreIssues, checking } = useSyncExternalStore(
    setup.subscribe,
    setup.getSnapshot,
  );
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    confirm.current?.focus();
    return () => element?.close();
  }, []);
  useEffect(() => setup.show(), [setup]);

  const dismiss = () => dialogs.answer(undefined);
  const summary = encoding
    ? [
        containerName(encoding.codec),
        [encoding.codec, ...(sound ? [sound.codec] : [])]
          .map((codec) => t(`export.video.codecName.${codec}`))
          .join(" + "),
        `${choice.width}×${choice.height}`,
        t("export.setup.fps", { fps: Number(rateOf(choice.fps).toFixed(2)) }),
        lengthText(setup.seconds),
        ...(size
          ? [
              t(size.sampled ? "export.setup.about" : "export.setup.atMost", {
                size: sizeText(size.bytes),
              }),
            ]
          : []),
      ].join(" · ")
    : "";
  const title = t("export.title");
  return (
    <dialog
      ref={dialog}
      className={`${host.wide} ${styles.dialog}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <form
        className={styles.content}
        onKeyDown={submitOnEnter}
        onSubmit={(event) => {
          event.preventDefault();
          const answer = setup.request();
          if (answer) dialogs.answer(answer);
        }}
      >
        <h2>{title}</h2>
        <div className={styles.choices}>
          <Cards setup={setup} />
          <div className={styles.body}>
            <Preview setup={setup} />
            <div className={styles.side}>
              <Fields setup={setup} />
              <button
                type="button"
                className={styles.moreButton}
                aria-expanded={open}
                aria-controls="export-more"
                onClick={() => setOpen(!open)}
              >
                <ChevronRight size={13} />
                {t("export.setup.more")}
              </button>
              {open && <More setup={setup} />}
            </div>
          </div>
        </div>
        {issue && (
          <div className={styles.issue} data-severity={issue.severity} role="status">
            <TriangleAlert size={14} />
            <span>
              {issue.text}
              {moreIssues > 0 && ` ${t("export.setup.moreIssues", { count: moreIssues })}`}
            </span>
            {issue.go && (
              <button
                type="button"
                className={styles.small}
                onClick={() => {
                  dismiss();
                  issue.go?.();
                }}
              >
                {t("export.setup.goThere")}
              </button>
            )}
          </div>
        )}
        <div className={styles.foot}>
          <output className={styles.summary}>{summary}</output>
          <div className={host.buttons}>
            <button type="button" onClick={dismiss}>
              {t("dialog.cancel")}
            </button>
            <button
              ref={confirm}
              type="submit"
              className={host.primary}
              disabled={!checking && !encoding}
            >
              {t(setup.waiting > 0 ? "export.queue.add" : "export.video.start")}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
