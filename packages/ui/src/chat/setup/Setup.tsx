import { SERVICE_GROUPS, SERVICE_KINDS, kindOf, type ServiceKind } from "@animaquill/agent";
import { ChevronDown, Laptop, SquareTerminal } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { ServiceAvatar } from "../aiParts.tsx";
import { Connect } from "./Connect.tsx";
import { RunHere } from "./OwnComputer.tsx";
import styles from "./setup.module.css";

/**
 * The services to start with: two that can be reached from China and see pictures, and Claude; the
 * AI tools on this computer go after them.
 */
const FIRST: readonly string[] = ["deepseek", "dashscope", "anthropic"];

/** A kind as people know it: Anthropic by its models. */
export const cardName = (kind: ServiceKind) => (kind.id === "anthropic" ? "Claude" : kind.name);

/**
 * Setting up AI, right in the chat: a card for each of the services to start with, and all the
 * others under "更多". A card opens in its place to the one thing it needs, the key. Nothing of it
 * is kept until it works, and whatever people wrote in the box stays there. A service that is there
 * already, without its key, gets it instead of a second one of its kind.
 */
export function Setup(props: {
  /** With the service set up. */
  readonly onDone: (service: string) => void;
  /** Goes to the examples, for people who would rather look first. */
  readonly seeExamples?: (() => void) | undefined;
}) {
  const workbench = useWorkbench();
  const { ai } = workbench;
  const { t } = useTranslation();
  const { services } = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  const [open, setOpen] = useState<string>();
  const [more, setMore] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const firstOfMore = useRef<HTMLDivElement>(null);
  const away = (kind: ServiceKind) => ai.isBlocked({ kind: kind.id, baseUrl: kind.baseUrl });
  const others = SERVICE_KINDS.filter((kind) => !FIRST.includes(kind.id));
  // What was asked for shows: opening "更多" goes to it, a card opened low down moves into view.
  useEffect(() => {
    if (more) firstOfMore.current?.querySelector("button")?.focus();
  }, [more]);
  // Under a conversation that is there already, it comes into view.
  useEffect(() => {
    list.current?.scrollIntoView({ block: "nearest" });
  }, []);
  useEffect(() => {
    if (open === undefined) return;
    list.current?.querySelector(`[data-kind="${open}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const back = (kind: string) => {
    setOpen(undefined);
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>(`[data-kind="${kind}"] button`)?.focus(),
    );
  };
  const card = (kind: ServiceKind) => {
    const isOpen = open === kind.id;
    return (
      <div
        key={kind.id}
        className={styles.card}
        data-testid="ai-setup-service"
        data-kind={kind.id}
        data-open={isOpen ? "" : undefined}
      >
        <button
          type="button"
          className={styles.head}
          aria-expanded={isOpen}
          onClick={() => setOpen(isOpen ? undefined : kind.id)}
        >
          <ServiceAvatar kind={kind.id} name={cardName(kind)} />
          <span className={styles.words}>
            <span className={styles.name}>{cardName(kind)}</span>
            <span className={styles.about}>{t(`ai.about.${kind.id}` as "ai.about.deepseek")}</span>
          </span>
          <ChevronDown size={14} aria-hidden className={styles.chevron} />
        </button>
        {isOpen && (
          <div
            className={styles.body}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              back(kind.id);
            }}
          >
            {away(kind) ? (
              <>
                <p className={styles.note}>{t("ai.setup.away", { service: cardName(kind) })}</p>
                <RunHere />
              </>
            ) : (
              <Connect
                kind={kind}
                name={kind.custom ? t("ai.add.ownName") : kind.name}
                service={kind.custom ? undefined : services.find((each) => each.kind === kind.id)}
                onDone={props.onDone}
              />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={styles.setup} data-testid="ai-setup" ref={list}>
      <h3 className={styles.title}>{t("ai.setup.title")}</h3>
      {FIRST.flatMap((id) => {
        const kind = kindOf(id);
        return kind ? [card(kind)] : [];
      })}
      <div className={styles.card} data-testid="ai-setup-local">
        <button type="button" className={styles.head} onClick={() => workbench.openLocalAiGuide()}>
          <span className={styles.sign}>
            <SquareTerminal size={16} aria-hidden />
          </span>
          <span className={styles.words}>
            <span className={styles.name}>{t("localAi.entry.card")}</span>
            <span className={styles.about}>{t("localAi.entry.cardAbout")}</span>
          </span>
        </button>
      </div>
      {!more ? (
        <button
          type="button"
          className={styles.more}
          data-testid="ai-setup-more"
          onClick={() => setMore(true)}
        >
          {t("ai.setup.more")}
        </button>
      ) : (
        <div className={styles.groups} ref={firstOfMore}>
          {SERVICE_GROUPS.map((group) => {
            const kinds = others.filter((kind) => kind.group === group && !away(kind));
            if (kinds.length === 0) return null;
            return (
              <section key={group} aria-label={t(`ai.group.${group}`)}>
                <h4 className={styles.group}>{t(`ai.group.${group}`)}</h4>
                {kinds.map(card)}
              </section>
            );
          })}
          {others.some(away) && (
            <section aria-label={t("ai.group.away")}>
              <h4 className={styles.group}>
                <Laptop size={12} aria-hidden /> {t("ai.group.away")}
              </h4>
              {others.filter(away).map(card)}
            </section>
          )}
        </div>
      )}
      {props.seeExamples && (
        <button
          type="button"
          className={styles.more}
          data-testid="chat-see-examples"
          onClick={props.seeExamples}
        >
          {t("ai.setup.examples")}
        </button>
      )}
    </div>
  );
}
