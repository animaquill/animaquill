import type { Executor, Tx } from "../database.ts";

/**
 * Who may get an account. Someone GitHub knows who has none yet is either let in as they sign in
 * (`admit`), or waits (`signups`), with what GitHub gave sealed, until they give a code on a page of
 * the site (`POST /api/auth/signup`), and the policy says whether it is one (`redeem`). On the
 * platform it is an invite code; for a server of one team, a list of who may (`allowList`). Without
 * a policy nobody new gets in.
 */
export interface PeoplePolicy {
  /**
   * In the transaction that would make the account, as someone without one comes back from GitHub:
   * what to note of them once the account is there, in the same transaction, or undefined where
   * they wait for a code instead. Not asked of someone who has an account.
   */
  admit?(tx: Tx, person: GitHubPerson, at: Date): Promise<Admitted | undefined>;
  /**
   * In the transaction that makes the account: undefined where the code is not one (any more), or
   * what to note of it once the account is there, in the same transaction. `person`: who waits.
   */
  redeem(tx: Tx, code: string, at: Date, person: GitHubPerson): Promise<Admitted | undefined>;
  /**
   * Whether someone who has an account may sign in through GitHub now: yes unless said. Asked in
   * the transaction of the sign-in, with what GitHub just said of them, and of a sign-up that waits
   * once the account is there. Where not, they wait as someone new does (`signups`), and `redeem`
   * is asked again as they try. The person of the machine of `npx animaquill` is asked too, where
   * they come through GitHub.
   */
  stays?(tx: Tx, person: GitHubPerson, userId: string): Promise<boolean>;
  /**
   * Where someone waits who may not get in: on the page for an invite code unless said. With this,
   * as for a list of who may with no codes (a server of one team): on the page they set out from,
   * which hears from `GET /api/auth/session` that they wait and who to ask (`ask`, the login on
   * GitHub of whoever lets people in, where there is one), and asks again with
   * `POST /api/auth/signup` and an empty code.
   */
  readonly waitHere?: {
    readonly ask: (db: Executor) => Promise<string | undefined>;
    /**
     * Why a session that is not there any more ended, by the hash of its id, where this policy
     * ended it lately: "offList", as someone taken off the list of a server of one team. The page
     * that had it then says so, and who to ask, in place of only being signed out.
     */
    readonly ended?: (sessionHash: Buffer) => "offList" | undefined;
  };
}

/** Who someone is on GitHub, as signing in found out. */
export interface GitHubPerson {
  readonly id: number;
  readonly login: string;
}

export interface Admitted {
  onCreated(tx: Tx, userId: string): Promise<void>;
}

/** Nobody new gets in. */
export const NOBODY_NEW: PeoplePolicy = { redeem: async () => undefined };

const NOTHING_TO_NOTE: Admitted = { onCreated: async () => {} };

/**
 * Those on the list get an account as they first sign in, with no code; nobody else gets one. Each
 * is a GitHub account: by its number (which stays as the account is renamed, so the safer one), or
 * by its login, as GitHub has it now, in any case. Someone taken off the list keeps the account they
 * have: that is for whoever runs the server to disable.
 */
export const allowList = (people: readonly (number | string)[]): PeoplePolicy => {
  const ids = new Set<number>();
  const logins = new Set<string>();
  for (const each of people) {
    if (typeof each === "number") {
      if (!Number.isSafeInteger(each) || each <= 0)
        throw new Error(`not a number of a GitHub account: ${each}`);
      ids.add(each);
    } else {
      const login = each.trim().toLowerCase();
      if (!/^[a-z\d](?:[a-z\d-]{0,38})$/.test(login))
        throw new Error(`not a login of GitHub: ${JSON.stringify(each)}`);
      logins.add(login);
    }
  }
  return {
    admit: async (_tx, person) =>
      ids.has(person.id) || logins.has(person.login.toLowerCase()) ? NOTHING_TO_NOTE : undefined,
    redeem: async () => undefined,
  };
};
