import {
  isNearby,
  isThisComputer,
  kindOf,
  timedOut,
  type FailureKind,
  type ServiceConfig,
  type ServiceFailure,
} from "@animaquill/agent";
import type { TFunction } from "i18next";
import { blocksBrowsers, relayTroubleIn } from "./reach.ts";

/** Where a sentence names the service it could not talk to, and the service has no name known. */
const NO_NAME = "\uE000";

/**
 * Why a task failed, as the card of the failure tells it apart: the kinds of `ServiceFailure`, and
 * what a page that could not read an answer may have run into, each with a way out of its own:
 * this computer is offline; no page gets an answer of the service at all ("blocked"), or not when
 * it refuses a key ("unseen"); a program on this computer does not let the page in or is not there ("local");
 * the `npx animaquill` that this page is from is gone ("stopped"), or does not go through the proxy
 * program these people are online with ("proxy").
 */
export type FailureReason =
  FailureKind | "offline" | "blocked" | "unseen" | "local" | "stopped" | "proxy";

/** What people read about a failure: one sentence of what went wrong, and what was said. */
export interface FailureText {
  readonly advice: string;
  readonly detail: string | undefined;
  readonly reason: FailureReason;
}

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

/** Whether an address is this very computer's. */
const isHere = (baseUrl: string): boolean =>
  URL.canParse(baseUrl) && isThisComputer(new URL(baseUrl).hostname);

/** Whether this page cannot get to an address, being of https: plain http beyond the local network. */
function isTooPlain(baseUrl: string): boolean {
  if (typeof location === "undefined" || location.protocol !== "https:") return false;
  const url = URL.canParse(baseUrl) ? new URL(baseUrl) : undefined;
  return url?.protocol === "http:" && !isNearby(url.hostname);
}

/** Whether a service, at its own address, is out of reach for people who cannot get abroad. */
export function isAbroad(service: Pick<ServiceConfig, "kind" | "baseUrl"> | undefined): boolean {
  const kind = service && kindOf(service.kind);
  if (!kind || service.baseUrl !== kind.baseUrl) return false;
  return kind.abroad === true || kind.group === "abroad";
}

/** What was behind an answer that could not be read, as far as can be told from here. */
function unreadOf(
  failure: ServiceFailure,
  service: Pick<ServiceConfig, "kind" | "baseUrl"> | undefined,
): FailureReason {
  const why = relayTroubleIn(failure.message);
  if (why === "stopped" || why === "proxy") return why;
  if (service && isHere(service.baseUrl)) return "local";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (!service || why !== undefined) return "network";
  if (blocksBrowsers(service) || isTooPlain(service.baseUrl)) return "blocked";
  const kind = kindOf(service.kind);
  // Refusing a key takes no time: one that never answered did not get to that.
  if (timedOut(failure)) return "network";
  return kind?.hidesRefusal && service.baseUrl === kind.baseUrl ? "unseen" : "network";
}

/** Why a failure of a service was, see `FailureReason`. */
export function reasonOf(
  failure: ServiceFailure | undefined,
  service?: Pick<ServiceConfig, "kind" | "baseUrl">,
): FailureReason {
  if (!failure) return "other";
  const why = relayTroubleIn(failure.message);
  if (why !== undefined) return unreadOf(failure, service);
  return failure.kind === "network" ? unreadOf(failure, service) : failure.kind;
}

/**
 * What to tell people about a failure to talk to a service, one kind of failure in one short
 * sentence: what to do about it is on the buttons beside it.
 */
export function failureText(
  t: TFunction,
  failure: ServiceFailure | undefined,
  /** The service, where it is known. */
  service?: Pick<ServiceConfig, "name" | "kind" | "baseUrl">,
): FailureText {
  const message = failure?.message || undefined;
  const reason = reasonOf(failure, service);
  // Each kind has words of its own, by its name (`chat.failed.<kind>`). A name goes between
  // spaces, as Latin words do in Chinese; "服务", where none is known, goes without.
  const said = t as unknown as (key: string, options: object) => string;
  const say = (key: string, more: object = {}) => {
    const name = service?.name || NO_NAME;
    const text = said(key, { service: name, ...more, interpolation: { escapeValue: false } });
    return text.replace(/ ?\uE000 ?/gu, t("chat.failed.someService"));
  };
  // One that is abroad may be out of reach as such, which goes before anything else; the address
  // of an AI interface has a form people can check by, where the service is their own.
  const sentence =
    (reason === "network" || reason === "unseen") && isAbroad(service)
      ? `${reason}Abroad`
      : reason === "notApi" && service?.kind === "openai-compatible"
        ? "notApiV1"
        : reason === "blocked" && service && isTooPlain(service.baseUrl)
          ? "blockedPlain"
          : reason;
  const advice =
    reason !== "other"
      ? say(`chat.failed.${sentence}`)
      : // No kind of its own: what the service said, its first sentence, is the best there is.
        message === undefined || firstSaid(message) === ""
        ? t("chat.failed.other")
        : say("chat.failed.said", { said: firstSaid(message) });
  return {
    advice,
    // Without what only the way through this computer says to the editor.
    detail:
      message === undefined
        ? undefined
        : t("chat.detail", { message: message.replace(/aq-relay:[a-z]+ ?/iu, "") }),
    reason,
  };
}
