import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { AccessPolicy } from "./access.ts";
import type { Admitted, GitHubPerson, PeoplePolicy } from "./auth/people.ts";
import { forgetAuthorization } from "./auth/tokens.ts";
import type { Db, Executor, Tx } from "./database.ts";
import { sessions, users, workspacePeople } from "./schema.ts";

/**
 * A server of one team (`npx animaquill --listen`): a list of who may, by their login on GitHub,
 * and everyone on it, with the person of the machine it runs on (`UserKind` "local"), sees every
 * project of the server and may do everything with it. Nobody else gets in, nor keeps a session.
 *
 * - The list is in `workspace_people`, read again at every check (`WORKSPACE`, `isMember`): someone
 *   taken off is out at once, and their sessions go with them (`Workspace.remove`), so that what they
 *   have open (syncing, the relay of AI) ends too.
 * - Some of it is fixed, given in the settings the server is started with (`Workspace.fix`), in
 *   their order: the first of them is whoever runs it, who alone (with the person of the machine)
 *   changes the rest of the list (`Workspace.manages`), in "设置 › 服务器".
 * - Someone is put on it by the login as it was given; the first to sign in through GitHub with
 *   that login is who it is, by the number of that account (`github_id`) from then on, which stays
 *   as the account is renamed, so that who takes over the name after a rename is not let in
 *   (`enter`). Until then the entry makes no account here a member (`memberOf`).
 * - Someone not on it waits on the page they set out from, told who to ask, and gets in by trying
 *   again once they are on it (`workspacePeople`, see `PeoplePolicy.waitHere`): no account is made
 *   for anyone not on the list.
 */

/** What GitHub's logins look like: letters, digits and hyphens, up to 39. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** The key of a login on the list: GitHub's logins are the same in any case. Undefined: not one. */
export const loginKeyOf = (login: string): string | undefined => {
  const trimmed = login.trim().replace(/^@/, "");
  return LOGIN.test(trimmed) ? trimmed.toLowerCase() : undefined;
};

/**
 * Whether the person of `user` (a uuid) is of the workspace now, as a condition: the person of the
 * machine, or someone the list names by the number of their account. An entry that has none yet
 * (nobody of its login signed in since it was added) makes nobody a member: an account here has the
 * login it had at its last sign-in, which may be one it gave up since and someone else has now, the
 * one the entry is for. Its person becomes a member by signing in (`enter`). A disabled account is
 * of nobody's.
 */
const memberOf = (user: SQL): SQL => sql`exists (
  select 1 from ${users} u
  where u.id = ${user} and u.disabled_at is null and (
    u.kind = 'local' or exists (
      select 1 from ${workspacePeople} w
      where w.github_id = u.github_id
    )
  )
)`;

/** Whether the person is of the workspace now, by the list as it is. */
export const isMember = async (db: Executor, userId: string): Promise<boolean> => {
  const [row] = (
    await db.execute<{ member: boolean }>(sql`select ${memberOf(sql`${userId}::uuid`)} as member`)
  ).rows;
  return row?.member === true;
};

/**
 * Who may do what with which project on a server of one team: whoever is of the workspace now,
 * everything with every project; nobody else anything. The list is read at every check.
 */
export const WORKSPACE: AccessPolicy = {
  may: (db, userId) => isMember(db, userId),
  visible: (userId) => memberOf(sql`${userId}::uuid`),
  // Everyone of the workspace has every project in their list.
  readers: async (db) =>
    (
      await db
        .select({ id: users.id })
        .from(users)
        .where(memberOf(sql`${users.id}`))
    ).map((row) => row.id),
};

/**
 * Whether the person GitHub just said someone is may come in: on the list by the number of the
 * account, or by its login where nobody of that login came before, which ties that entry to this
 * account from now on. Its login is noted as GitHub has it now, for showing. The entry is locked to
 * the end of the transaction, so that taking it off at the same moment comes either before (and
 * this finds nothing) or after (and takes the session this makes along).
 */
const enter = async (tx: Tx, person: GitHubPerson): Promise<boolean> => {
  const [byNumber] = await tx
    .select({ loginKey: workspacePeople.loginKey, login: workspacePeople.login })
    .from(workspacePeople)
    .where(eq(workspacePeople.githubId, person.id))
    .for("update");
  if (byNumber) {
    if (byNumber.login !== person.login)
      await tx
        .update(workspacePeople)
        .set({ login: person.login })
        .where(eq(workspacePeople.loginKey, byNumber.loginKey));
    return true;
  }
  const key = loginKeyOf(person.login);
  if (!key) return false;
  const [byLogin] = await tx
    .select({ loginKey: workspacePeople.loginKey })
    .from(workspacePeople)
    .where(and(eq(workspacePeople.loginKey, key), isNull(workspacePeople.githubId)))
    .for("update");
  if (!byLogin) return false;
  await tx
    .update(workspacePeople)
    .set({ githubId: person.id, login: person.login })
    .where(eq(workspacePeople.loginKey, key));
  // Anyone who was on it by that login until now (an account renamed since) is not any more.
  await sendOut(tx);
  return true;
};

const NOTHING_TO_NOTE: Admitted = { onCreated: async () => {} };

/** The login of whoever runs the server, as the list has it: the first of those fixed. */
export const deployerOf = async (db: Executor): Promise<string | undefined> => {
  const [row] = await db
    .select({ login: workspacePeople.login })
    .from(workspacePeople)
    .where(eq(workspacePeople.fixed, 0));
  return row?.login;
};

/**
 * Who may get an account, and keep signing in, on a server of one team: those on its list (see
 * `enter`) and the person of the machine; nobody else, whatever code they give. Those not on it wait
 * on the page they came from, told who to ask (the first of those fixed).
 */
export const WORKSPACE_PEOPLE: PeoplePolicy = {
  admit: async (tx, person) => ((await enter(tx, person)) ? NOTHING_TO_NOTE : undefined),
  redeem: async (tx, _code, _at, person) =>
    (await enter(tx, person)) ? NOTHING_TO_NOTE : undefined,
  stays: async (tx, person, userId) => {
    const [user] = await tx.select({ kind: users.kind }).from(users).where(eq(users.id, userId));
    if (user?.kind === "local") return true;
    return enter(tx, person);
  },
  waitHere: { ask: deployerOf, ended: (hash) => (wasSentOut(hash) ? "offList" : undefined) },
};

/** Someone on the list, as "设置 › 服务器" shows them. */
export interface WorkspacePerson {
  /** What the entry is known by: the login as it was given, in lower case. */
  readonly key: string;
  readonly login: string;
  /** Given in the settings the server started with: only those change it. */
  readonly fixed: boolean;
  /** Whoever runs the server: the first of those fixed. */
  readonly deployer: boolean;
  /** Someone of this login signed in, and the entry is theirs by the number of their account. */
  readonly seen: boolean;
}

/** A person as the checks of the list take them. */
export interface PersonOfWorkspace {
  readonly kind: "github" | "local";
  readonly githubId: number | null;
  readonly login: string;
}

/** How long the server remembers that a session ended as its person was taken off the list. */
const SENT_OUT_MS = 7 * 24 * 60 * 60_000;
/** ...and of how many sessions at most: the oldest go first. */
const SENT_OUT_MOST = 10_000;
/**
 * The sessions that ended as their person was taken off the list, by the hash of their id (hex),
 * with when: for the page that had one to say why it is signed out (`PeoplePolicy.waitHere`). In
 * this process only: once it starts again, those pages are only signed out.
 */
const sentOut = new Map<string, number>();

const noteSentOut = (hashes: readonly Buffer[], at = Date.now()) => {
  for (const hash of hashes) {
    const key = hash.toString("hex");
    sentOut.delete(key);
    sentOut.set(key, at);
  }
  for (const [key, when] of sentOut) {
    if (sentOut.size <= SENT_OUT_MOST && at - when < SENT_OUT_MS) break;
    sentOut.delete(key);
  }
};

/** Whether the session of this hash ended lately as its person was taken off the list. */
export const wasSentOut = (hash: Buffer, now = Date.now()): boolean => {
  const key = hash.toString("hex");
  const at = sentOut.get(key);
  if (at === undefined) return false;
  if (now - at < SENT_OUT_MS) return true;
  sentOut.delete(key);
  return false;
};

/**
 * Ends the sessions of everyone who is not of the workspace any more, in `tx`, as they are taken
 * off the list: what they have open ends with them (`forgetAuthorization`), and the server notes
 * why, for their pages (`wasSentOut`). Noted before the transaction is through: should it not get
 * through, the sessions are still there, and a session that is there is all that is asked of. How
 * many.
 */
const sendOut = async (tx: Tx): Promise<number> => {
  const out = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        sql`${users.kind} <> 'local'`,
        sql`not ${memberOf(sql`${users.id}`)}`,
        sql`exists (select 1 from sessions s where s.user_id = ${users.id})`,
      ),
    )
    .for("update");
  if (out.length === 0) return 0;
  const ended = await tx
    .select({ idHash: sessions.idHash })
    .from(sessions)
    .where(
      inArray(
        sessions.userId,
        out.map(({ id }) => id),
      ),
    );
  noteSentOut(ended.map(({ idHash }) => idHash));
  for (const { id } of out) await forgetAuthorization(tx, id);
  return out.length;
};

/** The list of a server of one team, for its settings and for starting with its fixed part. */
export class Workspace {
  readonly #db: () => Db | undefined;

  constructor(db: () => Db | undefined) {
    this.#db = db;
  }

  #database(): Db {
    const db = this.#db();
    if (!db) throw new Error("the database is not there yet");
    return db;
  }

  /**
   * The fixed part as the settings give it now, in their order (the first is whoever runs the
   * server), in place of the one before: those no longer in it are off the list, and out. Logins
   * that cannot be ones are refused, before anything changes. How many sessions ended.
   */
  static async fix(db: Db, logins: readonly string[]): Promise<number> {
    const keys: { key: string; login: string }[] = [];
    for (const login of logins) {
      const key = loginKeyOf(login);
      if (!key) throw new Error(`not a login of GitHub: ${JSON.stringify(login)}`);
      if (!keys.some((each) => each.key === key))
        keys.push({ key, login: login.trim().replace(/^@/, "") });
    }
    return db.transaction(async (tx) => {
      // One at a time, should two starts on one database ever meet.
      await tx.execute(sql`lock table ${workspacePeople} in share row exclusive mode`);
      const before = await tx
        .select({ loginKey: workspacePeople.loginKey })
        .from(workspacePeople)
        .where(isNotNull(workspacePeople.fixed));
      await tx.update(workspacePeople).set({ fixed: null }).where(isNotNull(workspacePeople.fixed));
      for (const [index, { key, login }] of keys.entries())
        await tx
          .insert(workspacePeople)
          .values({ loginKey: key, login, fixed: index })
          .onConflictDoUpdate({ target: workspacePeople.loginKey, set: { fixed: index } });
      for (const { loginKey } of before)
        if (!keys.some((each) => each.key === loginKey))
          await tx.delete(workspacePeople).where(eq(workspacePeople.loginKey, loginKey));
      return sendOut(tx);
    });
  }

  /** Everyone on the list: those fixed in their order, then the others as they were added. */
  async list(): Promise<WorkspacePerson[]> {
    const rows = await this.#database()
      .select()
      .from(workspacePeople)
      .orderBy(sql`${workspacePeople.fixed} asc nulls last`, asc(workspacePeople.addedAt));
    return rows.map((row) => ({
      key: row.loginKey,
      login: row.login,
      fixed: row.fixed !== null,
      deployer: row.fixed === 0,
      seen: row.githubId !== null,
    }));
  }

  /**
   * The person of the machine it runs on (`UserKind` "local"), who is of the workspace whatever
   * the list says: with the login of the account of GitHub they connected (null where none, and
   * then they do not sign in on a team's server at all). Undefined where there is none yet.
   */
  async machine(): Promise<{ readonly login: string | null } | undefined> {
    const [row] = await this.#database()
      .select({ login: users.login, githubId: users.githubId })
      .from(users)
      .where(eq(users.kind, "local"));
    return row && { login: row.githubId === null ? null : row.login };
  }

  /**
   * Whether this person changes the list (and sees what only whoever runs the server sees): the
   * person of the machine, and the first of those fixed.
   */
  async manages(person: PersonOfWorkspace): Promise<boolean> {
    if (person.kind === "local") return true;
    const [first] = await this.#database()
      .select({ githubId: workspacePeople.githubId })
      .from(workspacePeople)
      .where(eq(workspacePeople.fixed, 0));
    // By the number of the account, once they signed in with that login, as for being a member.
    return first !== undefined && first.githubId !== null && first.githubId === person.githubId;
  }

  /** Whether the list has an entry of this key (`loginKeyOf`). */
  async has(key: string): Promise<boolean> {
    const [row] = await this.#database()
      .select({ loginKey: workspacePeople.loginKey })
      .from(workspacePeople)
      .where(eq(workspacePeople.loginKey, key));
    return row !== undefined;
  }

  /** Puts someone on the list by their login: "there" where they are on it already. */
  async add(login: string, by: string): Promise<"added" | "there" | "invalid"> {
    const key = loginKeyOf(login);
    if (!key) return "invalid";
    const made = await this.#database()
      .insert(workspacePeople)
      .values({ loginKey: key, login: login.trim().replace(/^@/, ""), addedBy: by })
      .onConflictDoNothing()
      .returning({ loginKey: workspacePeople.loginKey });
    return made.length > 0 ? "added" : "there";
  }

  /**
   * Takes someone off the list, by the key of their entry (`WorkspacePerson.key`), and ends the
   * sessions of whoever is not of the workspace then: "fixed" for one the settings of the server
   * give, which only those change.
   */
  async remove(key: string): Promise<"removed" | "fixed" | "notFound"> {
    if (loginKeyOf(key) !== key) return "notFound";
    return this.#database().transaction(async (tx) => {
      const [row] = await tx
        .select({ fixed: workspacePeople.fixed })
        .from(workspacePeople)
        .where(eq(workspacePeople.loginKey, key))
        .for("update");
      if (!row) return "notFound";
      if (row.fixed !== null) return "fixed";
      await tx.delete(workspacePeople).where(eq(workspacePeople.loginKey, key));
      await sendOut(tx);
      return "removed";
    });
  }
}
