import {
  kindOf,
  type FailureKind,
  type ServiceConfig,
  type ServiceFailure,
} from "@animaquill/agent";
import type { TFunction } from "i18next";

/** Where a sentence names the service it could not talk to, and the service has no name known. */
const NO_NAME = "\uE000";

/**
 * Why a task failed, as the card of the failure tells it apart: the kinds of `ServiceFailure`, and
 * the quota of a service used up (which the kind "rate" has with too many requests).
 */
export type FailureReason = FailureKind | "quota";

/** What people read about a failure: one sentence of what went wrong, and what was said. */
export interface FailureText {
  readonly advice: string;
  readonly detail: string | undefined;
  readonly reason: FailureReason;
}

/** A quota used up, as services say it: no use trying again soon. */
const QUOTA = /quota|insufficient[_ ]?(?:balance|funds|credit)|billing|credit balance|余额|额度/iu;
/** How much of what a service said goes into the sentence. */
const SAID_LENGTH = 80;

/**
 * The first sentence of what a service said, for a failure of no kind known: the message of the
 * error where it is JSON, without the status in front.
 */
export function firstSaid(message: string): string {
  const text = message.replace(/^\s*\d{3}\s*/u, "").trim();
  let said = text;
  const start = text.indexOf("{");
  if (start >= 0) {
    try {
      const body = JSON.parse(text.slice(start)) as {
        error?: { message?: unknown } | string;
        message?: unknown;
      };
      const found =
        (typeof body.error === "object" && body.error?.message) ||
        (typeof body.error === "string" && body.error) ||
        body.message;
      if (typeof found === "string" && found.trim()) said = found.trim();
    } catch {
      // Not JSON after all: the words as they are.
    }
  }
  const [first = ""] = said.split(/(?<=[.!?。！？])\s|\n/u);
  return first.length > SAID_LENGTH ? `${first.slice(0, SAID_LENGTH - 1)}…` : first;
}

/**
 * What to tell people about a failure to talk to a service, one kind of failure in one short
 * sentence: what to do about it is on the buttons beside it. A service known to answer no web page
 * at its own address is said to be so, rather than that the network may be down.
 */
export function failureText(
  t: TFunction,
  failure: ServiceFailure | undefined,
  /** The service, where it is known. */
  service?: Pick<ServiceConfig, "name" | "kind" | "baseUrl">,
): FailureText {
  const message = failure?.message || undefined;
  const given = failure?.kind ?? "other";
  const kind: FailureReason =
    given === "rate" && message !== undefined && QUOTA.test(message) ? "quota" : given;
  // Each kind has a sentence of its own, by its name (`chat.failed.<kind>`). A name goes between
  // spaces, as Latin words do in Chinese; "服务", where none is known, goes without.
  const said = t as unknown as (key: string, options: object) => string;
  const say = (key: string, more: object = {}) => {
    const name = service?.name || NO_NAME;
    const text = said(key, { service: name, ...more, interpolation: { escapeValue: false } });
    return text.replace(/ ?\uE000 ?/gu, t("chat.failed.someService"));
  };
  const advice =
    kind === "network" && service && blocksBrowsers(service)
      ? say("chat.failed.blocked")
      : kind !== "other"
        ? say(`chat.failed.${kind}`)
        : // No kind of its own: what the service said, its first sentence, is the best there is.
          message === undefined || firstSaid(message) === ""
          ? t("chat.failed.other")
          : say("chat.failed.said", { said: firstSaid(message) });
  return {
    advice,
    detail: message === undefined ? undefined : t("chat.detail", { message }),
    reason: kind,
  };
}

/** Whether a service is one that answers no web page, at the address it has: only another helps. */
export function blocksBrowsers(service: Pick<ServiceConfig, "kind" | "baseUrl">): boolean {
  const kind = kindOf(service.kind);
  return kind?.blocksBrowsers === true && service.baseUrl === kind.baseUrl;
}
