import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { GitHubUnavailable } from "../../github/client.ts";
import { git, gitHttp, hasGit, type GitHttp } from "../../test/git-http.ts";
import { nodeDisk } from "../local/disk.ts";
import { Objects } from "../local/objects.ts";
import { writePack } from "./pack.ts";
import { sampleRepository } from "./pack.test.ts";
import { nextChunk, objectOf, readHistory } from "./plan.ts";
import {
  PushRejected,
  ReceivePack,
  ZERO_SHA,
  parseAdvertisement,
  parsePushAnswer,
  pktLine,
  refusalOf,
} from "./receive-pack.ts";

/**
 * Pushing over Git's smart HTTP (receive-pack.ts), to Git itself (`git http-backend`): the refs of
 * an empty repository and of one with refs, pushes that move a hidden ref and a branch with every
 * SHA as it was, one that breaks off and moves nothing, and what the other side says no with.
 */

if (!hasGit && process.env["CI"]) throw new Error("git is needed for these tests");

const MOVE = "refs/animaquill/move";

describe("pkt-lines and reports", () => {
  test("refs, with the capabilities on the first line, and an empty repository's line of none", () => {
    const advertised = Buffer.concat([
      pktLine("# service=git-receive-pack\n"),
      Buffer.from("0000"),
      pktLine(`${ZERO_SHA} capabilities^{}\0report-status delete-refs side-band-64k\n`),
      Buffer.from("0000"),
    ]);
    const empty = parseAdvertisement(advertised);
    expect(empty.refs.size).toBe(0);
    expect([...empty.capabilities]).toEqual(["report-status", "delete-refs", "side-band-64k"]);
    const some = parseAdvertisement(
      Buffer.concat([
        pktLine("# service=git-receive-pack\n"),
        Buffer.from("0000"),
        pktLine(`${"a".repeat(40)} refs/heads/main\0report-status atomic\n`),
        pktLine(`${"b".repeat(40)} ${MOVE}\n`),
        Buffer.from("0000"),
      ]),
    );
    expect(Object.fromEntries(some.refs)).toEqual({
      "refs/heads/main": "a".repeat(40),
      [MOVE]: "b".repeat(40),
    });
  });

  test("a report in side band 1, whatever it is cut into, and messages of band 2", () => {
    const report = Buffer.concat([
      pktLine("unpack ok\n"),
      pktLine("ok refs/heads/main\n"),
      pktLine("ng refs/tags/x non-fast-forward\n"),
      Buffer.from("0000"),
    ]);
    const banded = Buffer.concat([
      pktLine(Buffer.concat([Buffer.from([2]), Buffer.from("remote: hello\n")])),
      pktLine(Buffer.concat([Buffer.from([1]), report.subarray(0, 7)])),
      pktLine(Buffer.concat([Buffer.from([1]), report.subarray(7)])),
      Buffer.from("0000"),
    ]);
    const parsed = parsePushAnswer(banded, true);
    expect(parsed.unpack).toBe("ok");
    expect(parsed.refs.get("refs/heads/main")).toEqual({ ok: true });
    expect(parsed.refs.get("refs/tags/x")).toEqual({ ok: false, reason: "non-fast-forward" });
    expect(parsed.messages).toBe("remote: hello\n");
    expect(() => parsePushAnswer(Buffer.from("00zz"), true)).toThrow();
  });

  test("what the other side says no with, as why", () => {
    expect(refusalOf("non-fast-forward", "")).toBe("remoteMoved");
    expect(refusalOf("fetch first", "")).toBe("remoteMoved");
    expect(refusalOf("failed to update ref", "")).toBe("remoteMoved");
    expect(
      refusalOf("pre-receive hook declined", "remote: error: GH001: Large files detected."),
    ).toBe("tooLarge");
    expect(
      refusalOf(
        "refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission",
        "",
      ),
    ).toBe("noWorkflowPermission");
    expect(refusalOf("missing necessary objects", "")).toBe("unpack");
    expect(refusalOf("pre-receive hook declined", "remote: no")).toBe("refused");
  });
});

describe.skipIf(!hasGit)("pushing to Git itself", () => {
  let root: string;
  let server: GitHttp;
  let sample: ReturnType<typeof sampleRepository>;
  let objects: Objects;
  let history: Awaited<ReturnType<typeof readHistory>>;
  const TOKEN = "ghs_secret-of-the-test";
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "aq-receive-"));
    sample = sampleRepository(join(root, ".."));
    server = await gitHttp(root);
    objects = new Objects(sample.bare, nodeDisk(), process.platform);
    history = await readHistory(objects, sample.head);
  });
  afterAll(async () => {
    await server?.close();
    rmSync(root, { recursive: true, force: true });
  });

  let made = 0;
  const remote = (options: { fetch?: typeof fetch } = {}) => {
    made += 1;
    const name = `r${made}.git`;
    git(root, "init", "-q", "--bare", "-b", "main", name);
    git(join(root, name), "config", "http.receivepack", "true");
    return {
      dir: join(root, name),
      client: new ReceivePack({
        url: `${server.url}/${name}`,
        token: async () => TOKEN,
        ...(options.fetch && { fetch: options.fetch }),
      }),
    };
  };
  const packOf = (shas: readonly string[]) => () =>
    writePack(shas, (sha) => objectOf(objects, sha));

  test("into a hidden ref a part at a time, then the branch: every commit as it was", async () => {
    const { dir, client } = remote();
    const empty = await client.refs();
    expect(empty.refs.size).toBe(0);
    expect(empty.capabilities.has("report-status")).toBe(true);
    let from = ZERO_SHA;
    let boundary: string | undefined;
    for (;;) {
      const chunk = await nextChunk(objects, history, boundary, 1);
      if (!chunk) break;
      await client.push(
        [{ ref: MOVE, from, to: chunk.to }],
        packOf(chunk.shas),
        empty.capabilities,
      );
      from = chunk.to;
      boundary = chunk.to;
    }
    const refs = await client.refs();
    expect(refs.refs.get(MOVE)).toBe(sample.head);
    // Git has no branch yet, and then the one.
    expect(git(dir, "branch", "--list").trim()).toBe("");
    await client.push(
      [{ ref: "refs/heads/main", from: ZERO_SHA, to: sample.head }],
      packOf([]),
      refs.capabilities,
    );
    await client.push(
      [{ ref: MOVE, from: sample.head, to: ZERO_SHA }],
      undefined,
      refs.capabilities,
    );
    const after = await client.refs();
    expect(Object.fromEntries(after.refs)).toEqual({ "refs/heads/main": sample.head });
    expect(git(dir, "rev-list", "main")).toBe(git(sample.bare, "rev-list", "main"));
    expect(git(dir, "fsck", "--strict", "--no-dangling")).toBeDefined();
    // The token only ever in the header.
    for (const request of server.requests) expect(request.url).not.toContain(TOKEN);
    expect(server.requests.at(-1)!.authorization).toBe(
      `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`,
    );
  });

  test("a push that breaks off moves no ref, and the next one from where it is goes through", async () => {
    let cut = true;
    const breaking: typeof fetch = async (input, init) => {
      if (cut && init?.method === "POST" && init.body instanceof ReadableStream) {
        cut = false;
        // Some of it goes, then the line breaks.
        const reader = (init.body as ReadableStream<Uint8Array>).getReader();
        const head: Uint8Array[] = [];
        const first = await reader.read();
        if (first.value) head.push(first.value);
        await reader.cancel();
        throw new TypeError("fetch failed");
      }
      return fetch(input, init);
    };
    const { dir, client } = remote({ fetch: breaking });
    const refs = await client.refs();
    const chunk = (await nextChunk(objects, history, undefined, Infinity))!;
    await expect(
      client.push(
        [{ ref: MOVE, from: ZERO_SHA, to: chunk.to }],
        packOf(chunk.shas),
        refs.capabilities,
      ),
    ).rejects.toBeInstanceOf(GitHubUnavailable);
    expect((await client.refs()).refs.size).toBe(0);
    expect(git(dir, "for-each-ref").trim()).toBe("");
    await client.push(
      [{ ref: MOVE, from: ZERO_SHA, to: chunk.to }],
      packOf(chunk.shas),
      refs.capabilities,
    );
    expect((await client.refs()).refs.get(MOVE)).toBe(sample.head);
  });

  test("a ref that is not where the push says, and a hook that declines, are said as such", async () => {
    const { dir, client } = remote();
    const refs = await client.refs();
    const chunk = (await nextChunk(objects, history, undefined, Infinity))!;
    await client.push(
      [{ ref: MOVE, from: ZERO_SHA, to: chunk.to }],
      packOf(chunk.shas),
      refs.capabilities,
    );
    // Pushed from "nothing" again, while there is something.
    const moved = await client
      .push([{ ref: MOVE, from: ZERO_SHA, to: history.chain[1]! }], packOf([]), refs.capabilities)
      .catch((error: unknown) => error);
    expect(moved).toBeInstanceOf(PushRejected);
    expect((moved as PushRejected).reason).toBe("remoteMoved");
    expect((await client.refs()).refs.get(MOVE)).toBe(sample.head);
    // A hook of the other side's that says no, with what it says.
    writeFileSync(join(dir, "hooks", "pre-receive"), "#!/bin/sh\necho 'not today' >&2\nexit 1\n");
    chmodSync(join(dir, "hooks", "pre-receive"), 0o755);
    const declined = await client
      .push(
        [{ ref: "refs/heads/main", from: ZERO_SHA, to: sample.head }],
        packOf([]),
        refs.capabilities,
      )
      .catch((error: unknown) => error);
    expect(declined).toBeInstanceOf(PushRejected);
    expect((declined as PushRejected).reason).toBe("refused");
    expect((declined as PushRejected).said).toContain("not today");
    expect(git(dir, "branch", "--list").trim()).toBe("");
  });

  test("a repository that is not there is gone; what does not answer is tried again", async () => {
    const missing = new ReceivePack({ url: `${server.url}/nothing.git`, token: async () => TOKEN });
    await expect(missing.refs()).rejects.toMatchObject({ name: "RepoPaused", reason: "gone" });
    const down = new ReceivePack({
      url: "http://127.0.0.1:1/x.git",
      token: async () => TOKEN,
      refsTimeoutMs: 2000,
    });
    await expect(down.refs()).rejects.toBeInstanceOf(GitHubUnavailable);
    let asked = 0;
    const turnedDown = new ReceivePack({
      url: `${server.url}/whatever.git`,
      token: async (fresh) => {
        asked += 1;
        return fresh ? "fresh" : "old";
      },
      fetch: async () => new Response("no", { status: 401 }),
    });
    await expect(turnedDown.refs()).rejects.toMatchObject({
      name: "RepoPaused",
      reason: "uninstalled",
    });
    expect(asked).toBe(2);
  });
});
