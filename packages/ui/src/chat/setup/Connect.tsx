import {
  checkBaseUrl,
  needsKey,
  type ListedModel,
  type ServiceConfig,
  type ServiceFailure,
  type ServiceKind,
} from "@animaquill/agent";
import { CircleAlert, ExternalLink, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { CapabilityIcon, capabilityOf } from "../CapabilityIcon.tsx";
import { failureText } from "../failure.ts";
import { CommandFor } from "./OwnComputer.tsx";
import { asksForThisComputer } from "./own-computer.ts";
import styles from "./setup.module.css";

/** What a service that is not set up lacks, as far as it got. */
type Step =
  | { readonly at: "key" }
  | { readonly at: "trying" }
  | { readonly at: "failed"; readonly failure: ServiceFailure }
  /** The key works; people pick the models, or name one where the service lists none. */
  | { readonly at: "choose"; readonly models: readonly ListedModel[]; readonly key: string };

/** How many models show at once before people type to find more. */
const MOST_SHOWN = 100;

/**
 * Connecting one service, in the place it was asked for: its key, tried as soon as it is pasted, or
 * once Enter says it is all there; an address first for a server of one's own; nothing for a program
 * on this computer. What it came to shows in one line under it. Where none of the models it would
 * start with is there, they are listed to tick right here. Done, the service is set up and ready.
 */
export function Connect(props: {
  readonly kind: ServiceKind;
  readonly name: string;
  /** A service that is set up already, and lacks a key or a model. */
  readonly service?: ServiceConfig | undefined;
  readonly onDone: () => void;
}) {
  const { kind, service } = props;
  const { ai } = useWorkbench();
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>({ at: "key" });
  const [shown, setShown] = useState(false);
  const [address, setAddress] = useState(service?.baseUrl ?? kind.baseUrl);
  const [asks, setAsks] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController>(undefined);
  const wantsKey = needsKey(kind.id);
  const where = { kind: kind.id, name: props.name, baseUrl: address };

  const connect = async (key: string, models?: readonly string[]) => {
    const baseUrl = checkBaseUrl(address);
    if (baseUrl === undefined) return;
    running.current?.abort();
    const own = new AbortController();
    running.current = own;
    setStep({ at: "trying" });
    const came = await ai.connect(
      {
        kind: kind.id,
        name: props.name,
        baseUrl,
        ...(service && { service: service.id }),
        ...(service?.api && { api: service.api }),
        ...(service?.headers && { headers: service.headers }),
      },
      key,
      { signal: own.signal, ...(models && { models }) },
    );
    // Set up, the chat shows something else in this place already.
    if (came?.state === "ok") props.onDone();
    if (own.signal.aborted || came?.state === "ok") return;
    running.current = undefined;
    if (came?.state === "choose") setStep({ at: "choose", models: came.models, key });
    else if (came) setStep({ at: "failed", failure: came.failure });
    else setStep({ at: "key" });
  };
  const start = useEffectEvent(() => void connect(""));

  // Going away stops what is on its way: nothing is set up behind people's backs.
  useEffect(() => () => running.current?.abort(), []);
  // A program on this computer needs nothing of people, unless the browser asks them first.
  useEffect(() => {
    if (!kind.local) return;
    const gone = new AbortController();
    void (ai.reaches ? Promise.resolve(false) : asksForThisComputer()).then((asking) => {
      if (gone.signal.aborted) return;
      setAsks(asking);
      if (!asking) start();
    });
    return () => gone.abort();
  }, [ai, kind.local]);
  // What is wrong with a key is put right in it; what to do about it shows whole.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step.at !== "failed") return;
    if (wantsKey) field.current?.select();
    form.current?.scrollIntoView({ block: "nearest" });
  }, [step, wantsKey]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const key = field.current?.value.trim() ?? "";
    if (key === "" && wantsKey) field.current?.focus();
    else void connect(key);
  };

  if (step.at === "choose")
    return (
      <Choose
        models={step.models}
        custom={kind.custom === true}
        onBack={() => setStep({ at: "key" })}
        onPick={(models) => void connect(step.key, models)}
      />
    );
  const trying = step.at === "trying";
  const failed = step.at === "failed" ? failureText(t, step.failure, where) : undefined;
  return (
    <form
      className={styles.form}
      onSubmit={submit}
      ref={form}
      data-testid="ai-connect"
      data-step={step.at}
    >
      {kind.custom && !service && (
        <label className={styles.field}>
          <span className={styles.label}>{t("ai.baseUrl")}</span>
          <input
            className={styles.input}
            value={address}
            placeholder="https://"
            spellCheck={false}
            autoFocus
            data-testid="ai-connect-address"
            aria-invalid={address.trim() !== "" && checkBaseUrl(address) === undefined}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
      )}
      {!kind.local && (
        <label className={styles.field}>
          <span className={styles.label}>
            <span>{t(wantsKey ? "ai.key" : "ai.setup.keyIfAny")}</span>
            {kind.keyUrl && (
              <a
                href={kind.keyUrl}
                target="_blank"
                rel="noreferrer"
                className={styles.get}
                data-testid="ai-connect-get-key"
              >
                {t("ai.setup.getKey")}
                <ExternalLink size={11} aria-hidden />
              </a>
            )}
          </span>
          <span className={styles.secret}>
            <input
              ref={field}
              className={styles.input}
              type={shown ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              autoFocus={wantsKey}
              readOnly={trying}
              placeholder={t(wantsKey ? "ai.setup.paste" : "ai.setup.optional")}
              data-testid="ai-connect-key"
              onPaste={() => {
                // Read once it is in the field. A server of one's own may still lack its address.
                setTimeout(() => {
                  if (checkBaseUrl(address) !== undefined) submit();
                });
              }}
              onChange={() => {
                if (step.at === "failed") setStep({ at: "key" });
              }}
            />
            <button
              type="button"
              className={styles.eye}
              aria-label={t(shown ? "ai.keyHide" : "ai.keyShow")}
              title={t(shown ? "ai.keyHide" : "ai.keyShow")}
              aria-pressed={shown}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setShown(!shown)}
            >
              {shown ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
            </button>
          </span>
        </label>
      )}
      {trying && (
        <p className={styles.result} role="status">
          <LoaderCircle size={13} aria-hidden className={styles.spin} />
          {t("ai.setup.trying")}
        </p>
      )}
      {asks && step.at === "key" && <p className={styles.note}>{t("ai.setup.browserAsks")}</p>}
      {failed && (
        <div className={styles.failed} role="alert" data-reason={failed.reason}>
          <p className={styles.result} title={failed.detail}>
            <CircleAlert size={13} aria-hidden className={styles.alert} />
            <span>{failed.advice}</span>
          </p>
          <CommandFor reason={failed.reason} kind={kind.id} />
        </div>
      )}
      {!trying && (kind.custom || asks || failed) && (
        <button type="submit" className={styles.primary} data-testid="ai-connect-go">
          {t(failed ? "ai.setup.again" : "ai.setup.connect")}
        </button>
      )}
      {step.at === "key" && !kind.local && <p className={styles.note}>{t("ai.setup.keyStays")}</p>}
    </form>
  );
}

/** Models to tick, or one to name where the service lists none. */
function Choose(props: {
  readonly models: readonly ListedModel[];
  readonly custom: boolean;
  readonly onBack: () => void;
  readonly onPick: (models: readonly string[]) => void;
}) {
  const { models } = props;
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<readonly string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const none = models.length === 0;
  const needle = query.trim().toLowerCase();
  const found = models
    .filter((model) => `${model.id} ${model.name ?? ""}`.toLowerCase().includes(needle))
    .slice(0, MOST_SHOWN);
  const named = none ? query.trim() : "";
  const chosen = named !== "" ? [named] : picked;
  return (
    <form
      className={styles.form}
      ref={form}
      data-testid="ai-choose"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen.length > 0) props.onPick(chosen);
      }}
    >
      <p className={styles.result}>
        {none ? t(props.custom ? "ai.setup.noList" : "ai.setup.noModels") : t("ai.setup.choose")}
      </p>
      <input
        className={styles.input}
        type={none ? "text" : "search"}
        value={query}
        spellCheck={false}
        autoFocus
        aria-label={t(none ? "ai.setup.modelName" : "ai.filter")}
        placeholder={t(none ? "ai.setup.modelName" : "ai.filterCount", { count: models.length })}
        data-testid="ai-choose-query"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // Enter on a search that leaves one takes that one.
          const [only] = found;
          if (event.key !== "Enter" || found.length !== 1 || !only || picked.length > 0) return;
          event.preventDefault();
          props.onPick([only.id]);
        }}
      />
      {!none && (
        <div className={styles.models} role="group" aria-label={t("ai.models")}>
          {found.map((model) => {
            const capability = capabilityOf(model);
            return (
              <label key={model.id} className={styles.model} data-testid="ai-choose-model">
                <input
                  type="checkbox"
                  checked={picked.includes(model.id)}
                  onChange={(event) =>
                    setPicked(
                      event.target.checked
                        ? [...picked, model.id]
                        : picked.filter((id) => id !== model.id),
                    )
                  }
                />
                <span className={styles.modelName} title={model.id}>
                  {model.name ?? model.id}
                </span>
                {capability && <CapabilityIcon capability={capability} size={13} />}
              </label>
            );
          })}
        </div>
      )}
      <div className={styles.actions}>
        <button
          type="submit"
          className={styles.primary}
          disabled={chosen.length === 0}
          data-testid="ai-choose-use"
        >
          {picked.length > 1 ? t("ai.setup.useCount", { count: picked.length }) : t("ai.setup.use")}
        </button>
        <button type="button" className={styles.plain} onClick={props.onBack}>
          {t("ai.setup.back")}
        </button>
      </div>
    </form>
  );
}
