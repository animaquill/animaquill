import { ChevronDown, Mic, RotateCcw, Settings2, Square, TextQuote, Timer, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { useTrackName } from "../mixer/names.ts";
import { Bubble } from "../parts/Bubble.tsx";
import { Button, IconButton } from "../parts/Button.tsx";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { plainScale } from "../parts/number-entry.ts";
import { NumberField } from "../parts/NumberField.tsx";
import { Switch } from "../parts/Switch.tsx";
import { Tip } from "../parts/Tip.tsx";
import { formatCombo } from "../workbench/keys.ts";
import { GOOD_FROM, GOOD_TO, alongMeter, type LevelWord } from "./level.ts";
import { voiceRows } from "./place.ts";
import { ScriptView } from "./ScriptView.tsx";
import { MOST_ADJUST } from "./settings.ts";
import { takeTime } from "./time.ts";
import styles from "./VoiceBar.module.css";

function useVoice() {
  const { voice, voicePreferences } = useWorkbench();
  return {
    voice,
    preferences: voicePreferences,
    snapshot: useSyncExternalStore(voice.subscribe, voice.getSnapshot),
    settings: useSyncExternalStore(voicePreferences.subscribe, voicePreferences.getSnapshot),
  };
}

/** The red button, and how long it has been going: the one thing on the bar that is not small. */
function Record() {
  const { t } = useTranslation();
  const { keybindings } = useWorkbench();
  const { voice, snapshot } = useVoice();
  const { phase, mic, count, delay } = snapshot;
  const seconds = useSyncExternalStore(voice.subscribeLive, () => {
    const live = voice.live();
    return live ? Math.floor(live.to - live.from) : 0;
  });
  const recording = phase === "recording";
  const name = recording
    ? t("voice.stop")
    : phase === "countdown"
      ? t("voice.cancel")
      : t("voice.start");
  const combo = keybindings.keysFor("timeline.recordVoice")[0];
  const isReady = recording || phase === "countdown" || (phase === "idle" && mic === "ready");
  return (
    <>
      <Tip
        name={name}
        usage={recording ? "" : t("voice.startUsage")}
        shortcut={combo ? formatCombo(combo, keybindings.platform) : undefined}
      >
        <button
          type="button"
          className={styles.record}
          data-phase={phase}
          aria-label={name}
          {...(!isReady || delay === "measuring" ? { "aria-disabled": true } : {})}
          onClick={() => {
            if (isReady) voice.toggle();
          }}
        >
          {recording ? <Square size={11} fill="currentColor" /> : <span className={styles.dot} />}
        </button>
      </Tip>
      <span className={styles.time} data-phase={phase} data-testid="voice-time">
        {phase === "countdown" ? count : takeTime(seconds)}
      </span>
    </>
  );
}

/** What a microphone is called, or what stands for it as long as the browser does not say. */
function useDeviceName() {
  const { t } = useTranslation();
  const { snapshot } = useVoice();
  return (id: string) => {
    const at = snapshot.devices.findIndex((device) => device.id === id);
    const label = snapshot.devices[at]?.label;
    if (label) return label;
    return at > 0 ? t("voice.unnamed", { number: at + 1 }) : t("voice.defaultDevice");
  };
}

/** A button that shows what is chosen, and a menu of the rest. */
function Chooser(props: {
  readonly label: string;
  readonly usage: string;
  readonly value: string;
  readonly icon?: ReactNode;
  readonly prefix?: string;
  readonly className?: string | undefined;
  readonly disabled?: boolean;
  readonly items: () => readonly (readonly MenuItem[])[];
}) {
  const { label, usage, value, icon, prefix, className, disabled, items } = props;
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{
    readonly x: number;
    readonly y: number;
    readonly groups: readonly (readonly MenuItem[])[];
  }>();
  return (
    <>
      <Tip name={value} usage={usage}>
        <Button
          ref={button}
          kind="bare"
          size="small"
          className={className}
          icon={icon}
          aria-label={`${label}：${value}`}
          aria-haspopup="menu"
          aria-expanded={menu !== undefined}
          disabled={disabled}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ x: box.left, y: box.bottom + 2, groups: items() });
          }}
        >
          {prefix && <span className={styles.prefix}>{prefix}</span>}
          <span className={styles.value}>{value}</span>
          <ChevronDown size={12} />
        </Button>
      </Tip>
      {menu && (
        <PopupMenu
          label={label}
          x={menu.x}
          y={menu.y}
          groups={menu.groups}
          onClose={() => {
            setMenu(undefined);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

function MicrophoneChooser() {
  const { t } = useTranslation();
  const { voice, preferences, snapshot, settings } = useVoice();
  const nameOf = useDeviceName();
  const { devices, device, phase } = snapshot;
  const choose = (id: string | undefined) => {
    if (id === undefined) preferences.forgetDevice();
    else preferences.change({ device: id });
    void voice.reopen();
  };
  return (
    <Chooser
      label={t("voice.microphone")}
      usage={t("voice.microphoneUsage")}
      icon={<Mic size={14} />}
      value={nameOf(device)}
      className={styles.device}
      disabled={phase !== "idle"}
      items={() => [
        // Chrome lists the one of the system first, under a name of its own.
        [
          ...(devices.some(({ id }) => id === "default")
            ? []
            : [
                {
                  id: "",
                  label: t("voice.defaultDevice"),
                  selected: settings.device === undefined,
                  run: () => choose(undefined),
                },
              ]),
          ...devices.map(({ id }) => ({
            id,
            label: nameOf(id),
            selected: id === (settings.device ?? "default"),
            run: () => choose(id === "default" ? undefined : id),
          })),
        ],
      ]}
    />
  );
}

const percent = (part: number) => `${(part * 100).toFixed(1)}%`;

/** How loud people are right now, drawn past React: it changes with every bit of sound. */
function Meter() {
  const { t } = useTranslation();
  const { voice } = useWorkbench();
  const root = useRef<HTMLDivElement>(null);
  const word: LevelWord = useSyncExternalStore(voice.subscribeLive, () => voice.getReading().word);
  useEffect(() => {
    let frame: number | undefined;
    const draw = () => {
      frame = undefined;
      const { now, peak } = voice.getReading();
      const { current } = root;
      current?.style.setProperty("--now", percent(1 - alongMeter(now)));
      current?.style.setProperty("--peak", percent(alongMeter(peak)));
      current?.setAttribute("aria-valuenow", String(Math.round(now)));
    };
    draw();
    const stop = voice.subscribeLive(() => (frame ??= requestAnimationFrame(draw)));
    return () => {
      stop();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [voice]);
  return (
    <Tip name={t("voice.level")} usage={t(`voice.wordUsage.${word}`)}>
      <div className={styles.level} data-word={word}>
        <div
          ref={root}
          className={styles.meter}
          role="meter"
          aria-label={t("voice.level")}
          aria-valuemin={-60}
          aria-valuemax={0}
          style={{
            // Where speech should peak.
            ["--good-from" as string]: percent(alongMeter(GOOD_FROM)),
            ["--good-to" as string]: percent(alongMeter(GOOD_TO)),
          }}
        >
          <span className={styles.fill} />
          <span className={styles.peak} />
        </div>
        {word !== "good" && (
          <span className={styles.word} role="status">
            {t(`voice.word.${word}`)}
          </span>
        )}
      </div>
    </Tip>
  );
}

/** Which track it goes on, as the timeline is now. */
function TrackChooser() {
  const { t } = useTranslation();
  const { timeline } = useWorkbench();
  const { voice, snapshot } = useVoice();
  useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const nameOf = useTrackName();
  const target = voice.target();
  const landing = useSyncExternalStore(timeline.subscribeView, () => voice.landing());
  return (
    <Chooser
      label={t("voice.to")}
      usage={t("voice.toUsage")}
      prefix={t("voice.to")}
      value={landing ? nameOf(landing) : t("voice.newTrack")}
      className={styles.track}
      disabled={snapshot.phase === "saving"}
      items={() => {
        const { model } = timeline;
        const rows = model ? voiceRows(model) : [];
        return [
          rows.map((row) => ({
            id: row.id,
            label: nameOf(row),
            selected: row.id === target?.id,
            run: () => voice.choose(row.id),
          })),
          [
            {
              id: "new",
              label: t("voice.newTrack"),
              selected: target === undefined,
              run: () => voice.choose("new"),
            },
          ],
        ];
      }}
    />
  );
}

/** Milliseconds; the arrow keys go by five, as less than that nobody hears. */
const ADJUST_SCALE = plainScale({
  min: -MOST_ADJUST,
  max: MOST_ADJUST,
  step: 5,
  perPixel: 1,
  digits: 0,
});

const CLEANING = ["noiseSuppression", "autoGainControl", "echoCancellation"] as const;

function Options({ anchor, onClose }: { anchor: DOMRect; onClose: () => void }) {
  const { t } = useTranslation();
  const { voice, preferences, snapshot, settings } = useVoice();
  const { delay, mic, phase } = snapshot;
  const row = (name: (typeof CLEANING)[number] | "hearOthers", onChange: (on: boolean) => void) => (
    <label key={name} className={styles.option}>
      <span>
        <strong>{t(`voice.option.${name}`)}</strong>
        <span>{t(`voice.optionUsage.${name}`)}</span>
      </span>
      <Switch label={t(`voice.option.${name}`)} checked={settings[name]} onChange={onChange} />
    </label>
  );
  return (
    <Bubble anchor={anchor} title={t("voice.options")} onClose={onClose} className={styles.bubble}>
      <div className={styles.options}>
        {CLEANING.map((name) =>
          row(name, (on) => {
            preferences.change({ [name]: on });
            void voice.reopen();
          }),
        )}
        {row("hearOthers", (on) => preferences.change({ hearOthers: on }))}
        <div className={styles.option}>
          <span>
            <strong>{t("voice.adjust")}</strong>
            <span role="status">
              {delay === "unknown" ? t("voice.adjustUsage") : t(`voice.delay.${delay}`)}
            </span>
          </span>
          <span className={styles.adjust}>
            <NumberField
              label={t("voice.adjust")}
              scale={ADJUST_SCALE}
              value={settings.adjust}
              className={styles.number}
              onCommit={(value) => preferences.change({ adjust: Math.round(value) })}
            />
            {t("voice.adjustUnit")}
            <Tip name={t("voice.measure")} usage={t("voice.measureUsage")}>
              <Button
                size="small"
                disabled={mic !== "ready" || phase !== "idle" || delay === "measuring"}
                onClick={() => void voice.measureDelay()}
              >
                {t("voice.measure")}
              </Button>
            </Tip>
          </span>
        </div>
      </div>
    </Bubble>
  );
}

/**
 * Recording, between the picture that people speak to and the buttons that play it: the
 * microphone, how loud it is, where it goes, and one red button. It stays open from one sentence to
 * the next.
 */
export default function VoiceBar() {
  const { t } = useTranslation();
  const { keybindings } = useWorkbench();
  const { voice, preferences, snapshot, settings } = useVoice();
  const { mic, phase, canRetake, delay } = snapshot;
  const [options, setOptions] = useState<DOMRect>();
  const problem = mic === "ready" || mic === "asking" || mic === "off" ? undefined : mic;
  const cannotRetake = phase === "idle" && (mic !== "ready" || delay === "measuring");
  const retakeKey = keybindings.keysFor("timeline.retakeVoice")[0];

  useEffect(() => {
    const changed = () => void voice.devicesChanged();
    navigator.mediaDevices?.addEventListener?.("devicechange", changed);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", changed);
  }, [voice]);

  // Escape calls off the countdown wherever the focus is: people are getting ready to speak.
  useEffect(() => {
    if (phase !== "countdown") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      voice.undo();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [phase, voice]);

  return (
    <section
      className={styles.bar}
      aria-label={t("voice.bar")}
      data-phase={phase}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || phase !== "idle" || event.defaultPrevented) return;
        // What opened from here, such as a menu, only closes itself.
        if (event.currentTarget.contains(event.target as Node)) voice.close();
      }}
    >
      {settings.scriptOpen && <ScriptView />}
      <div className={styles.row}>
        <Record />
        {problem ? (
          <div className={styles.problem} role="alert">
            <span>{t(`voice.problem.${problem}`)}</span>
            {problem !== "unsupported" && (
              <Button size="small" onClick={() => void voice.reopen()}>
                {t("voice.again")}
              </Button>
            )}
          </div>
        ) : mic === "asking" || mic === "off" ? (
          <div className={styles.problem} data-calm role="status">
            {t("voice.asking")}
          </div>
        ) : (
          <>
            <MicrophoneChooser />
            <Meter />
            <TrackChooser />
          </>
        )}
        <div className={styles.end}>
          {phase === "saving" && (
            <span className={styles.saving} role="status">
              {t("voice.saving")}
            </span>
          )}
          {((canRetake && !problem && phase === "idle") || phase === "recording") && (
            <Tip
              name={t("voice.retake")}
              usage={t("voice.retakeUsage")}
              shortcut={retakeKey && formatCombo(retakeKey, keybindings.platform)}
            >
              <Button
                kind="bare"
                size="small"
                className={styles.retake}
                aria-label={t("voice.retake")}
                {...(cannotRetake && { "aria-disabled": true })}
                icon={<RotateCcw size={15} />}
                onClick={() => {
                  if (!cannotRetake) voice.retake();
                }}
              >
                <span>{t("voice.retake")}</span>
              </Button>
            </Tip>
          )}
          <IconButton
            label={t("voice.countdown")}
            usage={t("voice.countdownUsage")}
            pressed={settings.countdown}
            onClick={() => preferences.change({ countdown: !settings.countdown })}
          >
            <Timer size={15} />
          </IconButton>
          <IconButton
            label={t("voice.script")}
            usage={t("voice.scriptUsage")}
            pressed={settings.scriptOpen}
            onClick={() => preferences.change({ scriptOpen: !settings.scriptOpen })}
          >
            <TextQuote size={15} />
          </IconButton>
          <IconButton
            label={t("voice.options")}
            usage={t("voice.optionsUsage")}
            aria-haspopup="dialog"
            aria-expanded={options !== undefined}
            {...(phase !== "idle" && { "aria-disabled": true })}
            onClick={(event) => {
              if (phase === "idle") setOptions(event.currentTarget.getBoundingClientRect());
            }}
          >
            <Settings2 size={15} />
          </IconButton>
          <IconButton label={t("voice.close")} onClick={() => voice.close()}>
            <X size={15} />
          </IconButton>
        </div>
      </div>
      {options && <Options anchor={options} onClose={() => setOptions(undefined)} />}
    </section>
  );
}
