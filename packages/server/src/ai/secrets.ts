import { createHash, timingSafeEqual } from "node:crypto";
import { randomToken } from "../seal.ts";

/**
 * The secrets of cloud AI, which the database keeps as hashes only (SHA-256):
 *
 * - "grant": what the page of a workroom works with (`ai_workrooms.grant_hash`): as its person, on
 *   its project only, and only where a route says so, see auth/grants.ts;
 * - "task": what the AI tool of a task calls the tools with, through `animaquill mcp --task`
 *   (`ai_tasks.token_hash`): only `/api/ai/relay`, only for that task, see ai/relay.ts.
 *
 * Each kind is hashed apart, and apart from the sessions of people (plain SHA-256, see seal.ts), so
 * that one never stands for another, whatever table it is looked up in; and each says what it is by
 * its prefix, as GitHub's tokens do, which is all that is looked at before it is looked up. 32
 * random bytes each. Neither ever goes in an address, a command line or a log.
 */
export type SecretKind = "grant" | "task";

const PREFIX: Readonly<Record<SecretKind, string>> = { grant: "aqw_", task: "aqt_" };

/** What a secret of a kind can be as it comes in: its prefix and base64url, nothing else. */
const SHAPE: Readonly<Record<SecretKind, RegExp>> = {
  grant: /^aqw_[A-Za-z0-9_-]{43}$/,
  task: /^aqt_[A-Za-z0-9_-]{43}$/,
};

export const newSecret = (kind: SecretKind): string => `${PREFIX[kind]}${randomToken()}`;

export const secretHash = (kind: SecretKind, value: string): Buffer =>
  createHash("sha256").update(`animaquill-ai-${kind}\0`, "utf8").update(value, "utf8").digest();

/** Whether what came can be a secret of this kind at all: nothing else is looked up. */
export const isSecret = (kind: SecretKind, value: string | undefined): value is string =>
  value !== undefined && SHAPE[kind].test(value);

/** Whether two hashes are the same, in a time that says nothing of where they differ. */
export const sameHash = (a: Uint8Array | null | undefined, b: Uint8Array): boolean =>
  a !== null && a !== undefined && a.length === b.length && timingSafeEqual(a, b);
