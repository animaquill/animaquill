import {
  REQUEST_TIMEOUT_MS,
  copyProblemOf,
  count,
  isObject,
  isProjectId,
  optional,
  text,
  unusableOf,
  withinTime,
} from "./answers.ts";
import {
  CloudSignedOut,
  type CloudAccess,
  type CloudProjectSummary,
  type CloudRelease,
  type CloudRemoveOptions,
  type CloudRemoveRefusal,
  type CloudRename,
  type CloudWake,
  type PlatformProjectUse,
  type PlatformSpace,
  type ReleaseBlock,
} from "./index.ts";

/**
 * The projects of a platform over its HTTP API, as a browser reaches it: the list people open one
 * from, and taking away one that has no repository. The host of a site gives where the API is, and
 * the headers it asks of requests that change something, as for `browserRepository`.
 *
 * - `GET    <api>/projects` answers `{ projects: [...] }`, each a `CloudProjectSummary`
 * - `DELETE <api>/projects/<project>[?archived=<seq>|?discard=1]` answers 204, or `{ error }` with
 *   404 "notFound", or 409 "hasRepository", "notArchived" (with `head`, `archivedSeq`, `state`,
 *   `reason`, `archiving`, `failures`) or "uploading" (with `uploads`)
 * - `POST   <api>/projects/<project>/release` answers 200 `{copy: "released"}`, or `{ error }` with
 *   409 "notReleasable" (with `why`, see `ReleaseBlock`) or "notLive", 403 "forbidden", 404
 *   "notFound"
 *
 * What comes back is read field by field: a platform of another version can say more, or less.
 * But only what the platform said in these words counts as an answer: whether a project is still
 * there, and whether one is gone, is what people are told before they take away the last copy of
 * something. An answer that is no list is no empty list, and one that is not the 204 is no "gone";
 * neither is no answer for a while, see `timeoutMs`.
 */

export interface BrowserCloudProjectsOptions {
  /** The address of a path of the platform's API, such as `/projects`. */
  readonly api: (path: string) => string;
  /** Headers the platform asks of requests that change something. */
  readonly changeHeaders?: Readonly<Record<string, string>>;
  readonly fetch?: typeof fetch;
  /** How long the platform has to answer, see `REQUEST_TIMEOUT_MS`. */
  readonly timeoutMs?: number;
}

type Repository = NonNullable<CloudProjectSummary["repository"]>;

const repositoryOf = (value: unknown): Repository | undefined => {
  if (!isObject(value)) return undefined;
  const id = count(value.id);
  const owner = text(value.owner);
  const name = text(value.name);
  if (id === undefined || owner === undefined || name === undefined) return undefined;
  return {
    id,
    owner,
    name,
    fullName: text(value.fullName) ?? `${owner}/${name}`,
    private: value.private === true,
    url: text(value.url) ?? "",
    ...(value.place === "local" && { place: "local" as const }),
    ...(value.place !== "local" && optional("movedFrom", text(value.movedFrom))),
    ...(value.moving === true && { moving: true as const }),
    state: value.state === "paused" ? "paused" : "ready",
    ...optional("reason", text(value.reason)),
    ...optional("checkedAt", count(value.checkedAt)),
    ...optional("unusable", unusableOf(value.unusable)),
  };
};

const sizeOf = (value: unknown): CloudProjectSummary["size"] => {
  if (!isObject(value)) return undefined;
  const documents = count(value.documents);
  if (documents === undefined) return undefined;
  const assets = isObject(value.assets) ? value.assets : undefined;
  const files = count(assets?.count);
  const bytes = count(assets?.bytes);
  return {
    documents,
    ...(files !== undefined &&
      bytes !== undefined && {
        assets: { count: files, bytes, elsewhere: count(assets?.elsewhere) ?? 0 },
      }),
  };
};

const archiveOf = (value: unknown): CloudProjectSummary["archive"] => {
  if (!isObject(value)) return undefined;
  return {
    ...optional("at", count(value.at)),
    seq: count(value.seq) ?? 0,
    behind: value.behind === true,
  };
};

/** What the platform knows the cover of a project by, see `CloudProjectSummary.cover`. */
const coverOf = (value: unknown): CloudProjectSummary["cover"] => {
  if (!isObject(value)) return undefined;
  const etag = text(value.etag);
  const at = count(value.at);
  // It goes into a request and a key of this browser: only what the platform makes of it.
  if (etag === undefined || at === undefined || !/^[\w-]{1,64}$/.test(etag)) return undefined;
  return { etag, at, ...(value.chosen === true && { chosen: true as const }) };
};

const durationOf = (value: unknown): number | undefined => {
  const ms = count(value);
  return ms !== undefined && ms >= 0 ? ms : undefined;
};

/**
 * A project as the platform listed it, or undefined for what is none: it needs an id that names a
 * project of a platform, see `isProjectId`. One whose name or time cannot be read is there all the
 * same, without a name and at no time: that the platform has the project is what counts most.
 */
export const projectSummaryOf = (value: unknown): CloudProjectSummary | undefined => {
  if (!isObject(value) || !isProjectId(value.id)) return undefined;
  return {
    id: value.id,
    name: text(value.name) ?? "",
    updatedAt: count(value.updatedAt) ?? 0,
    ...optional("description", text(value.description)),
    ...optional("createdAt", count(value.createdAt)),
    ...optional("openedAt", count(value.openedAt)),
    ...optional("releaseAt", count(value.releaseAt)),
    ...optional("copy", text(value.copy)),
    ...optional("releasedAt", count(value.releasedAt)),
    ...optional("copyProblem", copyProblemOf(value.copyProblem)),
    ...optional("size", sizeOf(value.size)),
    ...optional("repository", repositoryOf(value.repository)),
    ...optional("archive", archiveOf(value.archive)),
    ...optional("attention", text(value.attention)),
    ...optional("cover", coverOf(value.cover)),
    ...optional("durationMs", durationOf(value.durationMs)),
  };
};

/**
 * Why the platform kept a project it was asked to take away, in its own words, see
 * `CloudRemoveRefusal`: undefined for anything else, which says nothing either way.
 */
export const refusalOf = (answer: unknown): CloudRemoveRefusal | undefined => {
  if (!isObject(answer)) return undefined;
  if (answer.error === "uploading")
    return { kind: "uploading", uploads: count(answer.uploads) ?? 0 };
  if (answer.error !== "notArchived") return undefined;
  const head = count(answer.head);
  const archivedSeq = count(answer.archivedSeq);
  if (head === undefined || archivedSeq === undefined) return undefined;
  return {
    kind: "notArchived",
    head,
    archivedSeq,
    state: text(answer.state) ?? "ready",
    ...optional("reason", text(answer.reason)),
    archiving: answer.archiving === true,
    ...optional("failures", count(answer.failures)),
  };
};

/** What asking for the working copy of a project came to, see `CloudAccess.wake`. */
export const wakeOf = (
  status: number,
  answer: unknown,
  retryAfter: number,
): CloudWake | undefined => {
  const said = isObject(answer) ? answer : {};
  if (status === 200 && said.copy === "live") return { copy: "live" };
  if ((status === 200 || status === 202) && said.copy === "restoring") return { copy: "restoring" };
  if (status === 404 && said.error === "notFound") return { copy: "missing" };
  const refused =
    status === 409 &&
    (said.error === "noRepository" || said.error === "unusable" || said.error === "notAllowed")
      ? said.error
      : status === 429 && said.error === "busy"
        ? "busy"
        : undefined;
  if (refused === undefined) return undefined;
  return {
    copy: "released",
    refused,
    ...optional("copyProblem", copyProblemOf(said.copyProblem)),
    ...optional(
      "retryAfter",
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    ),
  };
};

/** Why a copy is not let go of, as the platform said it: only with a code. */
export const releaseBlockOf = (value: unknown): ReleaseBlock | undefined => {
  if (!isObject(value)) return undefined;
  const code = text(value.code);
  if (code === undefined) return undefined;
  return {
    code,
    ...optional("reason", text(value.reason)),
    ...optional("count", count(value.count)),
    ...optional("failures", count(value.failures)),
    ...optional("detail", text(value.detail)),
  };
};

/** What letting go of a copy came to, see `CloudAccess.release`: only in the platform's words. */
export const releaseOf = (status: number, answer: unknown): CloudRelease | undefined => {
  const said = isObject(answer) ? answer : {};
  if (status === 200 && said.copy === "released") return { kind: "released" };
  if (status === 404 && said.error === "notFound") return { kind: "missing" };
  if (status === 403 && said.error === "forbidden") return { kind: "forbidden" };
  if (status === 409 && said.error === "notLive") return { kind: "notLive" };
  const why =
    status === 409 && said.error === "notReleasable" ? releaseBlockOf(said.why) : undefined;
  return why && { kind: "refused", why };
};

const limitOf = (value: unknown): number | null | undefined =>
  value === null ? null : count(value);

/**
 * What a person keeps on the platform, as `GET <api>/me/storage` says it (`platform`), see
 * `PlatformSpace`; undefined where it says nothing of it, or something else. A project said
 * otherwise than it should be is left out.
 */
export const platformSpaceOf = (value: unknown): PlatformSpace | undefined => {
  if (!isObject(value) || !isObject(value.count) || !Array.isArray(value.projects))
    return undefined;
  const limit = limitOf(value.limit);
  const used = count(value.used);
  const most = limitOf(value.count.limit);
  const counted = count(value.count.used);
  if (limit === undefined || used === undefined || most === undefined || counted === undefined)
    return undefined;
  const projects: PlatformProjectUse[] = [];
  for (const each of value.projects) {
    if (!isObject(each)) continue;
    const id = text(each.id);
    const name = typeof each.name === "string" ? each.name : undefined;
    const bytes = count(each.bytes);
    const state = text(each.state);
    if (id === undefined || name === undefined || bytes === undefined || state === undefined)
      continue;
    const why = releaseBlockOf(each.why);
    projects.push({
      id,
      name,
      bytes,
      state,
      ...(each.place === "local" && { place: "local" as const }),
      ...(each.releasable === true && why === undefined && { releasable: true as const }),
      ...optional("why", why),
    });
  }
  return { limit, used, count: { limit: most, used: counted }, projects };
};

export function browserCloudProjects(options: BrowserCloudProjectsOptions): Pick<
  CloudAccess,
  "list"
> & {
  readonly release: NonNullable<CloudAccess["release"]>;
  readonly remove: NonNullable<CloudAccess["remove"]>;
  readonly wake: NonNullable<CloudAccess["wake"]>;
  readonly rename: NonNullable<CloudAccess["rename"]>;
} {
  const request = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  return {
    list: () =>
      withinTime(timeoutMs, async (signal) => {
        const response = await request(options.api("/projects"), { cache: "no-store", signal });
        if (response.status === 401) throw new CloudSignedOut("Nobody is signed in");
        if (!response.ok) throw new Error(`The platform answered ${response.status}`);
        const answer: unknown = await response.json();
        const projects = isObject(answer) ? answer.projects : undefined;
        // As from a gateway, or a page that asks people to sign in: not "no projects".
        if (!Array.isArray(projects)) throw new Error("The platform's answer is not a list");
        const listed = new Map<string, CloudProjectSummary>();
        for (const each of projects) {
          const project = projectSummaryOf(each);
          // Each once: the first, as the list is in the order people see it in.
          if (project && !listed.has(project.id)) listed.set(project.id, project);
        }
        return [...listed.values()];
      }),
    remove: (project, condition: CloudRemoveOptions = {}) =>
      withinTime(timeoutMs, async (signal) => {
        const query =
          condition.discard === true
            ? "?discard=1"
            : condition.archived !== undefined
              ? `?archived=${Math.max(0, Math.floor(condition.archived))}`
              : "";
        const path = `/projects/${encodeURIComponent(project)}${query}`;
        const response = await request(options.api(path), {
          method: "DELETE",
          cache: "no-store",
          headers: { ...options.changeHeaders },
          signal,
        });
        // Only the platform's own yes: a gateway, or a page to sign in on, says 200 to anything.
        if (response.status === 204) return "removed";
        const answer: unknown = await response.json().catch(() => undefined);
        const said = isObject(answer) ? answer.error : undefined;
        if (response.status === 401 || said === "signedOut")
          throw new CloudSignedOut("Nobody is signed in");
        // Only in the platform's own words: a gateway says 404 too, and so does a platform that
        // takes no projects away, where the project is still there.
        if (response.status === 404 && said === "notFound") return "missing";
        if (response.status === 409 && said === "hasRepository") return "hasRepository";
        const refusal = response.status === 409 ? refusalOf(answer) : undefined;
        if (refusal) return refusal;
        throw new Error(`The platform answered ${response.status}`);
      }),
    wake: (project, { fromBranch = false } = {}) =>
      withinTime(timeoutMs, async (signal) => {
        const response = await request(
          options.api(`/projects/${encodeURIComponent(project)}/wake`),
          {
            method: "POST",
            cache: "no-store",
            headers: { ...options.changeHeaders, "content-type": "application/json" },
            body: JSON.stringify(fromBranch ? { fromBranch: true } : {}),
            signal,
          },
        );
        const answer: unknown = await response.json().catch(() => undefined);
        if (response.status === 401 || (isObject(answer) && answer.error === "signedOut"))
          throw new CloudSignedOut("Nobody is signed in");
        // Only in the platform's own words: a gateway says 404 and 409 too.
        const said = wakeOf(response.status, answer, Number(response.headers.get("retry-after")));
        if (!said) throw new Error(`The platform answered ${response.status}`);
        return said;
      }),
    release: (project) =>
      withinTime(timeoutMs, async (signal) => {
        const response = await request(
          options.api(`/projects/${encodeURIComponent(project)}/release`),
          {
            method: "POST",
            cache: "no-store",
            headers: { ...options.changeHeaders },
            signal,
          },
        );
        const answer: unknown = await response.json().catch(() => undefined);
        if (response.status === 401 || (isObject(answer) && answer.error === "signedOut"))
          throw new CloudSignedOut("Nobody is signed in");
        const said = releaseOf(response.status, answer);
        if (!said) throw new Error(`The platform answered ${response.status}`);
        return said;
      }),
    rename: (project, name) =>
      withinTime(timeoutMs, async (signal) => {
        const response = await request(
          options.api(`/projects/${encodeURIComponent(project)}/name`),
          {
            method: "PUT",
            cache: "no-store",
            headers: { ...options.changeHeaders, "content-type": "application/json" },
            body: JSON.stringify({ name }),
            signal,
          },
        );
        const answer: unknown = await response.json().catch(() => undefined);
        if (response.status === 401 || (isObject(answer) && answer.error === "signedOut"))
          throw new CloudSignedOut("Nobody is signed in");
        const said = renameOf(response.status, answer, Number(response.headers.get("retry-after")));
        if (!said) throw new Error(`The platform answered ${response.status}`);
        return said;
      }),
  };
}

/** What renaming a project came to, see `CloudAccess.rename`: only in the platform's own words. */
export const renameOf = (
  status: number,
  answer: unknown,
  retryAfter: number,
): CloudRename | undefined => {
  const said = isObject(answer) ? answer : {};
  if (status === 200 && typeof said.name === "string")
    return {
      kind: "renamed",
      name: said.name,
      ...optional("batch", typeof said.batch === "string" ? said.batch : undefined),
    };
  if (status === 404 && said.error === "notFound") return { kind: "missing" };
  if (status === 400 && said.error === "invalid") return { kind: "refused", why: "invalid" };
  if (status === 413 && said.error === "quota") return { kind: "refused", why: "quota" };
  if (status === 409 && (said.error === "locked" || said.error === "unusable"))
    return { kind: "refused", why: said.error };
  if (status === 409 && said.error === "waking") return { kind: "waking" };
  const woke = wakeOf(status, answer, retryAfter);
  return woke?.copy === "released" ? woke : undefined;
};
