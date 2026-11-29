import { GitHubUnavailable } from "../../github/client.ts";
import { RepoPaused } from "../repo-host.ts";

/**
 * Pushing to a repository over Git's smart HTTP (protocol v0, receive-pack), only as far as moving a
 * repository needs it: what refs the other side has (`refs`), and one push of a few ref updates with
 * a pack (`push`), whose answer says for each ref whether it moved (report-status, through
 * side-band-64k). The credential goes in the header of each request, Basic with the token as the
 * password, never into an address or a log.
 *
 * A pack that does not get through whole moves no ref: the other side takes a push as a whole or
 * not at all. So a push that broke off, for whatever reason, is pushed again from where the refs
 * are, which `refs` says.
 */

export const ZERO_SHA = "0".repeat(40);

/** What the other side has: its refs by their full names, and what it can do. */
export interface RemoteRefs {
  readonly refs: ReadonlyMap<string, string>;
  readonly capabilities: ReadonlySet<string>;
}

/** One ref to move: from what it is now (`ZERO_SHA`: not there) to `to` (`ZERO_SHA`: taken away). */
export interface RefUpdate {
  readonly ref: string;
  readonly from: string;
  readonly to: string;
}

/** Why the other side did not take a push, as far as it says. */
export type PushRefusal =
  /** The ref is not where the push said it was, or the push would not be a fast-forward. */
  | "remoteMoved"
  /** A file is larger than it takes (GitHub: 100 MB, GH001). */
  | "tooLarge"
  /** A file of `.github/workflows/`, which the token may not write. */
  | "noWorkflowPermission"
  /** The objects did not unpack, or are not all there. */
  | "unpack"
  /** Anything else it said no for, as a hook that declined. */
  | "refused";

export class PushRejected extends Error {
  override name = "PushRejected";
  readonly reason: PushRefusal;
  /** What it said, for people: the reason of the ref, and its messages. */
  readonly said: string;
  constructor(reason: PushRefusal, said: string) {
    super(`${reason}: ${said}`.slice(0, 500));
    this.reason = reason;
    this.said = said.slice(0, 500);
  }
}

const encoder = new TextEncoder();

/** A pkt-line: four hex digits of its length, itself included, and the data. */
export const pktLine = (data: string | Uint8Array): Buffer => {
  const bytes = typeof data === "string" ? Buffer.from(encoder.encode(data)) : Buffer.from(data);
  if (bytes.length + 4 > 65520) throw new Error("a pkt-line that is too long");
  return Buffer.concat([Buffer.from((bytes.length + 4).toString(16).padStart(4, "0")), bytes]);
};

export const FLUSH = Buffer.from("0000");

/**
 * The pkt-lines of some bytes, in their order: `null` for a flush. Rejects where the bytes are not
 * pkt-lines, or end in the middle of one.
 */
export const readPktLines = (bytes: Uint8Array): (Buffer | null)[] => {
  const lines: (Buffer | null)[] = [];
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  while (at < all.length) {
    if (at + 4 > all.length) throw new Error("the answer ends in the middle of a pkt-line");
    const head = all.subarray(at, at + 4).toString("latin1");
    if (!/^[0-9a-f]{4}$/.test(head)) throw new Error("the answer is not pkt-lines");
    const length = Number.parseInt(head, 16);
    if (length === 0 || length === 1 || length === 2) {
      // A flush (0000), and the delimiters of protocol v2, which say nothing here.
      if (length === 0) lines.push(null);
      at += 4;
      continue;
    }
    if (length < 4 || at + length > all.length)
      throw new Error("the answer ends in the middle of a pkt-line");
    lines.push(all.subarray(at + 4, at + length));
    at += length;
  }
  return lines;
};

const textOf = (line: Buffer) => line.toString("utf8").replace(/\n$/, "");

/** What `info/refs` of receive-pack says: refs and capabilities, after the service line. */
export const parseAdvertisement = (bytes: Uint8Array): RemoteRefs => {
  const lines = readPktLines(bytes);
  let at = 0;
  // "# service=git-receive-pack", and a flush after it.
  if (lines[0] && textOf(lines[0]).startsWith("# service=")) {
    at = 1;
    if (lines[at] === null) at += 1;
  }
  const refs = new Map<string, string>();
  let capabilities = new Set<string>();
  for (let first = true; at < lines.length; at += 1) {
    const line = lines[at];
    if (line === null || line === undefined) break;
    let text = textOf(line);
    if (first) {
      const nul = text.indexOf("\0");
      if (nul >= 0) {
        capabilities = new Set(
          text
            .slice(nul + 1)
            .split(" ")
            .filter(Boolean),
        );
        text = text.slice(0, nul);
      }
      first = false;
    }
    const match = /^([0-9a-f]{40}) (.+)$/.exec(text);
    if (!match) throw new Error("the refs are not as Git says them");
    const [, sha, name] = match as unknown as [string, string, string];
    // An empty repository says so with one line of no ref.
    if (name === "capabilities^{}" && sha === ZERO_SHA) continue;
    refs.set(name, sha);
  }
  return { refs, capabilities };
};

/** What one push came to, for each ref, as report-status says it. */
export interface PushReport {
  readonly unpack: string;
  readonly refs: ReadonlyMap<
    string,
    { readonly ok: true } | { readonly ok: false; readonly reason: string }
  >;
  /** What the other side said on the way (side band 2 and 3): for people only. */
  readonly messages: string;
}

/**
 * The answer of a push: with side-band-64k, the report in band 1 (pkt-lines of its own), progress
 * and messages in band 2, a fatal error in band 3; without it, the report itself.
 */
export const parsePushAnswer = (bytes: Uint8Array, sideBand: boolean): PushReport => {
  let report: Buffer;
  let messages = "";
  if (sideBand) {
    const parts: Buffer[] = [];
    for (const line of readPktLines(bytes)) {
      if (line === null || line.length === 0) continue;
      const band = line[0];
      const data = line.subarray(1);
      if (band === 1) parts.push(data);
      else if (band === 2 || band === 3) messages += data.toString("utf8");
    }
    report = Buffer.concat(parts);
  } else report = Buffer.from(bytes);
  const refs = new Map<string, { ok: true } | { ok: false; reason: string }>();
  let unpack = "";
  for (const line of readPktLines(report)) {
    if (line === null) continue;
    const text = textOf(line);
    if (text.startsWith("unpack ")) unpack = text.slice(7);
    else if (text.startsWith("ok ")) refs.set(text.slice(3), { ok: true });
    else if (text.startsWith("ng ")) {
      const rest = text.slice(3);
      const space = rest.indexOf(" ");
      refs.set(space < 0 ? rest : rest.slice(0, space), {
        ok: false,
        reason: space < 0 ? "" : rest.slice(space + 1),
      });
    }
  }
  return { unpack, refs, messages: messages.slice(0, 4000) };
};

/** Why a ref was not taken, as a `PushRefusal`, from what the other side said. */
export const refusalOf = (reason: string, messages: string): PushRefusal => {
  const said = `${reason}\n${messages}`;
  // Git says "failed to update ref" where the ref is not where the push said it was.
  if (
    /non-fast-forward|fetch first|stale info|failed to (?:lock|update ref)|cannot lock ref|reference already exists/i.test(
      reason,
    )
  )
    return "remoteMoved";
  if (/workflow/i.test(said)) return "noWorkflowPermission";
  if (/GH001|large files? detected|exceeds .*file size limit/i.test(said)) return "tooLarge";
  if (/missing necessary objects|unpacker error|unpack/i.test(reason)) return "unpack";
  return "refused";
};

export interface ReceivePackOptions {
  /** The repository's address for Git: https://github.com/<owner>/<name>.git */
  readonly url: string;
  /** The token to push with; `fresh` where the last one was turned down. */
  readonly token: (fresh: boolean) => Promise<string>;
  readonly fetch?: typeof fetch;
  /** Stops every request. */
  readonly signal?: AbortSignal | undefined;
  /** How long the refs may take to come. */
  readonly refsTimeoutMs?: number;
  /** How long a push may take, from its start to its answer. */
  readonly pushTimeoutMs?: number;
}

const USER_AGENT = "git/2.47.0 (AnimaQuill)";

/** A stream of what an iterator gives, a piece when asked for, and the iterator ended where it is cancelled. */
const streamOf = (pieces: AsyncIterator<Uint8Array>): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await pieces.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await pieces.return?.();
    },
  });

/** A client of receive-pack, see above. */
export class ReceivePack {
  readonly #options: ReceivePackOptions;
  readonly #fetch: typeof fetch;

  constructor(options: ReceivePackOptions) {
    this.#options = options;
    this.#fetch = options.fetch ?? fetch;
  }

  #signal(ms: number): AbortSignal {
    const own = AbortSignal.timeout(ms);
    return this.#options.signal ? AbortSignal.any([own, this.#options.signal]) : own;
  }

  static #authorization(token: string): string {
    return `Basic ${Buffer.from(`x-access-token:${token}`, "utf8").toString("base64")}`;
  }

  /**
   * A request, with a token that is fresh where the first is turned down (once). What then still
   * is 401 the App's installation does not take any more ("uninstalled", as GitHub's archive
   * says it, which looks again); 403 is a repository the token may not push to, 404 one that is not
   * there to it ("gone"); 5xx, 429 and what does not come through are tried again later.
   */
  async #request(
    what: string,
    path: string,
    init: (token: string) => RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    let answer: Response | undefined;
    for (const fresh of [false, true]) {
      const token = await this.#options.token(fresh);
      try {
        answer = await this.#fetch(`${this.#options.url}${path}`, {
          ...init(token),
          signal: this.#signal(timeoutMs),
        });
      } catch (error) {
        if (this.#options.signal?.aborted) throw new GitHubUnavailable("stopped");
        throw new GitHubUnavailable(
          `${what}: ${error instanceof Error ? error.name : "failed"} ${error instanceof Error ? error.message : ""}`.trim(),
        );
      }
      if (answer.status !== 401) break;
      await answer.body?.cancel().catch(() => {});
    }
    const status = answer!.status;
    if (status === 401)
      throw new RepoPaused("uninstalled", `${what}: a new token is not taken either`);
    if (status === 403) throw new RepoPaused("gone", `${what}: 403, not to be pushed to`);
    if (status === 404 || status === 410) throw new RepoPaused("gone", `${what}: ${status}`);
    if (status === 429 || status >= 500) {
      const retry = Number(answer!.headers.get("retry-after"));
      throw new GitHubUnavailable(
        `${what}: ${status}`,
        Number.isFinite(retry) && retry > 0 ? retry * 1000 : undefined,
      );
    }
    if (status !== 200) throw new GitHubUnavailable(`${what}: ${status}`);
    return answer!;
  }

  /** The refs the other side has now, and what it can do. */
  async refs(): Promise<RemoteRefs> {
    const answer = await this.#request(
      "GET info/refs",
      "/info/refs?service=git-receive-pack",
      (token) => ({
        headers: { authorization: ReceivePack.#authorization(token), "user-agent": USER_AGENT },
      }),
      this.#options.refsTimeoutMs ?? 60_000,
    );
    const bytes = new Uint8Array(await answer.arrayBuffer());
    try {
      return parseAdvertisement(bytes);
    } catch (error) {
      throw new GitHubUnavailable(`GET info/refs: ${(error as Error).message}`);
    }
  }

  /**
   * Moves these refs, with the pack `pack` makes (each time it is asked: a push that is turned down
   * for its token goes again), which has what they need that the other side does not have. None for
   * updates that only take refs away. Resolves once every ref moved; rejects with `PushRejected`
   * where one did not, and moves none then, as the push is atomic where the other side can do that
   * (`atomic`), and otherwise as far as it said.
   */
  async push(
    updates: readonly RefUpdate[],
    pack: (() => AsyncIterable<Uint8Array>) | undefined,
    capabilities: ReadonlySet<string>,
  ): Promise<PushReport> {
    if (updates.length === 0) throw new Error("nothing to push");
    const sideBand = capabilities.has("side-band-64k");
    const wanted = [
      "report-status",
      ...(sideBand ? ["side-band-64k"] : []),
      ...(capabilities.has("atomic") && updates.length > 1 ? ["atomic"] : []),
      ...(capabilities.has("quiet") ? ["quiet"] : []),
      "agent=animaquill",
    ];
    if (!capabilities.has("report-status")) throw new Error("the other side does not report");
    if (updates.some((update) => update.to === ZERO_SHA) && !capabilities.has("delete-refs"))
      throw new Error("the other side does not take refs away");
    const head = Buffer.concat([
      ...updates.map((update, index) =>
        pktLine(
          `${update.from} ${update.to} ${update.ref}${index === 0 ? `\0${wanted.join(" ")}` : ""}\n`,
        ),
      ),
      FLUSH,
    ]);
    const answer = await this.#request(
      "POST git-receive-pack",
      "/git-receive-pack",
      (token) => {
        const pieces = pack?.();
        const body = pieces
          ? streamOf(
              (async function* () {
                yield head;
                for await (const piece of pieces) yield piece;
              })(),
            )
          : head;
        return {
          method: "POST",
          headers: {
            authorization: ReceivePack.#authorization(token),
            "content-type": "application/x-git-receive-pack-request",
            accept: "application/x-git-receive-pack-result",
            "user-agent": USER_AGENT,
          },
          body,
          ...(pieces && { duplex: "half" }),
        } as RequestInit;
      },
      this.#options.pushTimeoutMs ?? 30 * 60_000,
    );
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await answer.arrayBuffer());
    } catch (error) {
      throw new GitHubUnavailable(`POST git-receive-pack: ${(error as Error).message}`);
    }
    let report: PushReport;
    try {
      report = parsePushAnswer(bytes, sideBand);
    } catch (error) {
      throw new GitHubUnavailable(`POST git-receive-pack: ${(error as Error).message}`);
    }
    if (report.unpack !== "ok") {
      // Nothing said at all: the answer broke off.
      if (report.unpack === "" && report.refs.size === 0)
        throw new GitHubUnavailable("POST git-receive-pack: no report came");
      throw new PushRejected("unpack", `${report.unpack} ${report.messages}`.trim());
    }
    for (const update of updates) {
      const said = report.refs.get(update.ref);
      if (said === undefined)
        throw new GitHubUnavailable(`POST git-receive-pack: nothing said of ${update.ref}`);
      if (!said.ok)
        throw new PushRejected(
          refusalOf(said.reason, report.messages),
          `${update.ref} ${said.reason} ${report.messages}`.trim(),
        );
    }
    return report;
  }
}
