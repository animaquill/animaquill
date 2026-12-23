import { kindOf, needsKey, type ServiceConfig } from "@animaquill/agent";
import {
  Clapperboard,
  EyeOff,
  ListChecks,
  MapPin,
  MoveRight,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { Copyable } from "../local-ai/Copyable.tsx";
import { ServiceAvatar } from "./aiParts.tsx";
import styles from "./ChatPanel.module.css";
import { RefIcon } from "./RefChip.tsx";
import { kindOfRef, linkOf, piecesOf } from "./refs.ts";
import { suggestionsOf, type Suggestion } from "./suggestions.ts";
import { Connect } from "./setup/Connect.tsx";
import { RUN_HERE } from "./setup/own-computer.ts";
import { Setup } from "./setup/Setup.tsx";
import setupStyles from "./setup/setup.module.css";
import { useChatUi } from "./ui.ts";

/** What each suggestion looks like before its words. */
const ICONS: Readonly<Record<Suggestion["key"], typeof Sparkles>> = {
  moveSelected: MoveRight,
  fadeSelected: Sparkles,
  problems: TriangleAlert,
  cutAssets: Clapperboard,
  titleScene: ListChecks,
  marker: MapPin,
};

/** What a service that is set up lacks, right in the chat: its key, or a computer to run on. */
function MissingKey(props: { readonly service: ServiceConfig }) {
  const { service } = props;
  const ui = useChatUi();
  const { t } = useTranslation();
  const { ai } = useWorkbench();
  const kind = kindOf(service.kind);
  if (!kind) return null;
  const away = ai.isBlocked(service);
  return (
    <div className={setupStyles.setup} data-testid="chat-missing">
      <div className={setupStyles.card} data-open="">
        <div className={setupStyles.head}>
          <ServiceAvatar kind={service.kind} name={service.name} />
          <span className={setupStyles.words}>
            <span className={setupStyles.name}>
              {away ? service.name : t("chat.missing.noKey", { service: service.name })}
            </span>
          </span>
        </div>
        <div className={setupStyles.body}>
          {away ? (
            <>
              <p className={setupStyles.note}>{t("ai.setup.away", { service: service.name })}</p>
              <Copyable text={RUN_HERE} />
            </>
          ) : (
            <Connect kind={kind} name={service.name} service={service} onDone={ui.focusInput} />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A conversation with nothing said yet: a service to connect, or what is missing before AI can
 * answer (a key, a model that is on), right here where it can be; else, at the foot of it, next to the box, a few things
 * to say, picked by how the project is right now (`suggestionsOf`), which go to the box, not out.
 */
export function EmptyStart(props: { readonly onExample: (text: string) => void }) {
  const workbench = useWorkbench();
  const { ai, chat, pointing, problems } = workbench;
  const ui = useChatUi();
  const { t } = useTranslation();
  const settings = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  useSyncExternalStore(chat.subscribe, chat.getSnapshot);
  const pointed = useSyncExternalStore(pointing.subscribe, pointing.getSnapshot);
  const found = useSyncExternalStore(problems.subscribe, problems.getSnapshot);
  const view = useSyncExternalStore(workbench.timeline.subscribe, workbench.timeline.getSnapshot);
  const { store } = useSession();
  const state = useProject(store);
  const now = chat.modelNow();
  const go = (service?: string) => workbench.openSettings({ group: "models", depth: 2, service });
  const missing = (text: string, button: string, act: () => void) => (
    <div className={styles.missing} data-testid="chat-missing">
      <p>{text}</p>
      <button type="button" className={styles.primary} onClick={act}>
        {button}
      </button>
    </div>
  );
  if (settings.services.length === 0) return <Setup onDone={ui.focusInput} />;
  const lacksKey = (service: ServiceConfig) =>
    needsKey(service.kind) && !settings.keyed.has(service.id);
  if (!now) {
    const keyless = settings.services.find(lacksKey);
    if (keyless) return <MissingKey service={keyless} />;
  }
  if (!now) return missing(t("chat.missing.noModel"), t("chat.missing.enable"), () => go());
  const name = ai.modelOf(now.ref.service, now.ref.model)?.name ?? now.ref.model;
  if (now.state === "gone")
    return missing(t("chat.hold.modelGone"), t("chat.missing.otherModel"), () => ui.openModels());
  if (now.state === "off") {
    return missing(t("chat.missing.off", { model: name }), t("chat.missing.enable"), () =>
      go(now.ref.service),
    );
  }
  const service = now.service;
  if (service && lacksKey(service)) return <MissingKey service={service} />;
  const blind = ai.modelOf(now.ref.service, now.ref.model)?.image === false;
  const timeline = view.model ? state?.timelines[view.model.id] : undefined;
  const playhead = view.model ? pointing.timeRef() : undefined;
  const suggestions = suggestionsOf({
    selectedClips: pointed.from === "timeline" ? pointed.count : 0,
    problems: found.errors + found.warnings,
    clips: timeline ? Object.keys(timeline.clips ?? {}).length : undefined,
    assets: Object.keys(state?.assets ?? {}).length,
    playhead: playhead && linkOf(playhead),
  });
  const say = t as unknown as (key: string, values: object) => string;
  return (
    <div className={styles.suggestions} data-testid="chat-suggestions">
      {blind && (
        <p className={styles.blind} data-testid="chat-blind">
          <EyeOff size={13} aria-hidden />
          <span>
            {t("chat.missing.blind", { model: name, interpolation: { escapeValue: false } })}
          </span>
          <button
            type="button"
            className={styles.link}
            onClick={() => ui.openModels({ pictures: true })}
          >
            {t("chat.missing.seeing")}
          </button>
        </p>
      )}
      {suggestions.map(({ key, values }) => {
        const text = say(`chat.suggest.${key}`, {
          ...values,
          interpolation: { escapeValue: false },
        });
        const Icon = ICONS[key];
        return (
          <button
            key={key}
            type="button"
            className={styles.suggestion}
            data-testid="chat-suggestion"
            data-key={key}
            onClick={() => props.onExample(text)}
          >
            <Icon size={13} aria-hidden />
            <span>
              {/* Blocks as they look in the box, which is where they go: not links here. */}
              {piecesOf(text).map((piece, index) =>
                "ref" in piece ? (
                  <span key={index} className={styles.chip} data-kind={kindOfRef(piece.ref.href)}>
                    <RefIcon kind={kindOfRef(piece.ref.href)} />
                    <span className={styles.chipLabel}>{piece.ref.label}</span>
                  </span>
                ) : (
                  <span key={index}>{piece.text}</span>
                ),
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
