import {
  ChevronDown,
  Clapperboard,
  FileText,
  Image,
  Music,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Square,
  Timer,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { chooseFiles } from "../../media/choose-files.ts";
import { shortName } from "../../chat/model/models.ts";
import { ASK_ACCEPT, ASK_LENGTHS, ASK_SHAPES, isScript, type AskLength } from "../../start/ask.ts";
import { useWorkbench } from "../context.ts";
import { Button, IconButton } from "../../parts/Button.tsx";
import { Menu, type MenuItem } from "../../parts/Menu.tsx";
import { Signal } from "../../parts/Signal.tsx";
import styles from "./AskBox.module.css";

/** What the page asks of the box. */
export interface AskBoxHandle {
  /** The caret goes to the end of the words. */
  focus(): void;
}

const SHAPE_ICONS = {
  landscape: RectangleHorizontal,
  portrait: RectangleVertical,
  square: Square,
} as const;

/** The ratio of a shape as people know it. */
const SHAPE_RATIOS = { landscape: "16:9", portrait: "9:16", square: "1:1" } as const;

function FileIcon({ file }: { file: File }) {
  const [kind] = file.type.split("/");
  const Icon = isScript(file)
    ? FileText
    : kind === "audio"
      ? Music
      : kind === "video"
        ? Clapperboard
        : Image;
  return <Icon size={14} aria-hidden="true" />;
}

/**
 * Where people say what video they want: their words, what goes with them, its shape, how long it
 * is, and which model makes it. One line high where there are projects already, and as high as the
 * words are. What it says is kept by `StartAsk`, and what becomes of it is `startFromAsk`.
 */
export function AskBox({ compact, ref }: { compact: boolean; ref?: Ref<AskBoxHandle> }) {
  const workbench = useWorkbench();
  const { ask, ai } = workbench;
  const { t } = useTranslation();
  const asked = useSyncExternalStore(ask.subscribe, ask.getSnapshot);
  const settings = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  const words = useRef<HTMLTextAreaElement>(null);
  const { text, files, shape, length, starting } = asked;

  const focus = useCallback(() => {
    const box = words.current;
    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
  }, []);
  useImperativeHandle(ref, () => ({ focus }), [focus]);
  // With nothing else on the page to do, people write right away.
  useEffect(() => {
    if (!compact) focus();
  }, [compact, focus]);
  // As high as the words are, up to what the style allows. `field-sizing` is not everywhere yet.
  useLayoutEffect(() => {
    const box = words.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  });

  const start = () => void workbench.startFromAsk();
  const add = async () => {
    ask.addFiles(await chooseFiles(ASK_ACCEPT, true));
    focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter that takes a word of an input method is not for the box.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (ask.isReady) start();
  };
  const onPaste = (event: ClipboardEvent) => {
    const pasted = [...event.clipboardData.files];
    if (pasted.length === 0) return;
    event.preventDefault();
    ask.addFiles(pasted);
  };

  const lengthText = (each: AskLength) => t(`start.ask.lengths.${each ?? "any"}`);
  const models = settings.services.flatMap((service) =>
    ai
      .modelsFor(service.id)
      .filter((model) => service.enabled.includes(model.id))
      .map((model) => ({ service, id: model.id, name: model.name ?? model.id })),
  );
  const names = models.map(({ name }) => name);
  const usual = ai.defaultModel();
  const used = asked.model ?? (usual && { service: usual.service.id, model: usual.model });
  const usedName = models.find(
    (each) => each.service.id === used?.service && each.id === used.model,
  )?.name;
  const modelMenu = (): MenuItem[][] => [
    ...settings.services
      .map((service) =>
        models
          .filter((each) => each.service.id === service.id)
          .map(({ id, name }): MenuItem => ({
            id: `${service.id} ${id}`,
            label: name,
            selected: used?.service === service.id && used.model === id,
            run: () => ask.setModel({ service: service.id, model: id }),
          })),
      )
      .filter((group) => group.length > 0),
    [
      {
        id: "manage",
        label: t("start.ask.manage"),
        run: () => workbench.openSettings({ group: "models", depth: 2 }),
      },
    ],
  ];
  const ShapeIcon = SHAPE_ICONS[shape];

  return (
    <form
      className={styles.box}
      data-compact={compact || undefined}
      data-testid="start-ask"
      aria-label={t("start.ask.title")}
      aria-busy={starting}
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
      onMouseDown={(event) => {
        // The whole box is the field: a click next to the words goes to them.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        focus();
      }}
    >
      {starting && <Signal state="working" className={styles.signal} />}
      <textarea
        ref={words}
        className={styles.words}
        rows={1}
        aria-label={t("start.ask.title")}
        placeholder={t("start.ask.title")}
        value={text}
        readOnly={starting}
        onChange={(event) => ask.write(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      {files.length > 0 && (
        <ul className={styles.files}>
          {files.map((file) => (
            <li key={`${file.name} ${file.size} ${file.lastModified}`}>
              <FileIcon file={file} />
              <span title={file.name}>{file.name}</span>
              <button
                type="button"
                aria-label={t("start.ask.remove", {
                  name: file.name,
                  interpolation: { escapeValue: false },
                })}
                disabled={starting}
                onClick={() => ask.removeFile(file)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.foot}>
        <IconButton size="large" label={t("start.ask.add")} onClick={() => void add()}>
          <Plus size={18} aria-hidden="true" />
        </IconButton>
        <Menu
          label={t("start.ask.shape", { shape: t(`start.ask.shapes.${shape}`) })}
          triggerClassName={styles.option}
          trigger={
            <>
              <ShapeIcon size={15} aria-hidden="true" />
              <span className={styles.optionWord}>{t(`start.ask.shapes.${shape}`)}</span>
              <span className={styles.number}>{SHAPE_RATIOS[shape]}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </>
          }
          groups={() => [
            ASK_SHAPES.map((each) => ({
              id: each,
              label: `${t(`start.ask.shapes.${each}`)} ${SHAPE_RATIOS[each]}`,
              selected: each === shape,
              run: () => ask.setShape(each),
            })),
          ]}
        />
        <Menu
          label={t("start.ask.length", { length: lengthText(length) })}
          triggerClassName={styles.option}
          trigger={
            <>
              <Timer size={15} aria-hidden="true" />
              <span>{lengthText(length)}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </>
          }
          groups={() => [
            ASK_LENGTHS.map((each) => ({
              id: String(each),
              label: lengthText(each),
              selected: each === length,
              run: () => ask.setLength(each),
            })),
          ]}
        />
        <span className={styles.space} />
        <button
          type="button"
          className={styles.option}
          data-quiet=""
          data-testid="start-local-ai"
          onClick={() => workbench.openLocalAiGuide()}
        >
          {t("start.ask.localAi")}
        </button>
        {models.length > 0 && (
          <Menu
            label={t("start.ask.model", {
              model: usedName ?? "",
              interpolation: { escapeValue: false },
            })}
            triggerClassName={styles.option}
            align="end"
            trigger={
              <>
                <span>
                  {usedName === undefined ? t("start.ask.manage") : shortName(usedName, names)}
                </span>
                <ChevronDown size={12} aria-hidden="true" />
              </>
            }
            groups={modelMenu}
          />
        )}
        <Button
          kind="ai"
          size="large"
          submit
          className={styles.go}
          data-testid="start-go"
          disabled={!ask.isReady}
        >
          {t(starting ? "start.ask.starting" : "start.ask.start")}
        </Button>
      </div>
    </form>
  );
}
