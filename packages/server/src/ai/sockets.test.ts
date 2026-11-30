import type { AddressInfo } from "node:net";
import {
  Reassembler,
  SYNC_CLOSE,
  SYNC_LIMITS,
  SYNC_PROTOCOL,
  encodeSyncMessage,
  readSyncServerMessage,
  type SyncServerMessage,
} from "@animaquill/host/sync";
import { AI_CLOSE } from "@animaquill/tools/ai-page";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { WebSocket } from "ws";
import { OWNER_ONLY } from "../access.ts";
import { buildApp } from "../app.ts";
import type { Accounts } from "../auth/accounts.ts";
import { loadConfig } from "../config.ts";
import { fixedLimits } from "../limits.ts";
import { SyncHub } from "../sync/hub.ts";
import { newProject, quiet, world, type World } from "../test/archive-support.ts";
import { createTestDatabase, TEST_DATABASE, type TestDatabase } from "../test/database.ts";
import { FakeExecutor } from "../test/fake-executor.ts";
import { Workrooms } from "./workrooms.ts";

/**
 * The WebSockets of cloud AI as the page of a workroom and `animaquill mcp --task` reach them
 * (sockets.ts, auth/grants.ts): the grant syncs its project and nothing else, opens the page's
 * channel, and is answered with neither; the task's token reaches only the relay, never from a
 * page; neither works once its workroom closed or its task ended, and what is open closes. A real
 * server on a port. Needs AQ_TEST_DATABASE, see vitest.config.ts.
 */

const ORIGIN = "https://editor.example.com";

interface Opened {
  readonly socket: WebSocket;
  readonly status?: number | undefined;
  readonly protocol?: string | undefined;
  readonly closed: Promise<{ code: number }>;
  readonly texts: unknown[];
  readonly sync: SyncServerMessage[];
}

const open = (url: string, headers: Record<string, string>, protocols?: string[]) =>
  new Promise<Opened>((resolve) => {
    const socket = new WebSocket(url, protocols ?? [], { headers });
    const texts: unknown[] = [];
    const sync: SyncServerMessage[] = [];
    const frames = new Reassembler(SYNC_LIMITS.state);
    const closed = new Promise<{ code: number }>((settle) =>
      socket.on("close", (code) => settle({ code })),
    );
    socket.on("message", (data, isBinary) => {
      if (!isBinary) {
        texts.push(JSON.parse(String(data)));
        return;
      }
      const whole = frames.take(new Uint8Array(data as Buffer));
      if (whole === "more") return;
      const message = whole && readSyncServerMessage(whole);
      if (message) sync.push(message);
    });
    socket.on("unexpected-response", (_request, response) => {
      resolve({ socket, status: response.statusCode, closed, texts, sync });
      socket.terminate();
    });
    socket.on("open", () => resolve({ socket, protocol: socket.protocol, closed, texts, sync }));
    socket.on("error", () => {});
  });

const until = async (what: () => boolean) => {
  for (let turn = 0; turn < 400 && !what(); turn++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  expect(what()).toBe(true);
};

describe.skipIf(!TEST_DATABASE)("the WebSockets of cloud AI", () => {
  let t: TestDatabase;
  let app: ReturnType<typeof buildApp>;
  let base: string;
  let hub: SyncHub;
  let w: World;
  let executor: FakeExecutor;
  let workrooms: Workrooms;

  beforeAll(async () => {
    t = await createTestDatabase();
    w = await world(t.db);
    hub = new SyncHub({ db: t.db, log: quiet });
    executor = new FakeExecutor();
    workrooms = new Workrooms({
      db: t.db,
      executor,
      limits: fixedLimits({}),
      access: OWNER_ONLY,
      log: quiet,
    });
    const config = loadConfig({ AQ_VERSION: "test", PUBLIC_ORIGIN: ORIGIN }, () => undefined);
    app = buildApp(
      config,
      {
        checkDatabase: async () => true,
        ready: () => true,
        accounts: () => ({ session: async () => undefined }) as unknown as Accounts,
        sync: () => hub,
        db: () => t.db,
        workrooms: () => workrooms,
      },
      false,
    );
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    base = `ws://127.0.0.1:${port}`;
  });
  afterAll(async () => {
    await app?.close();
    await t?.drop();
  });

  /** A project of the person's with an open workroom and a running task. */
  const workroom = async () => {
    const project = await newProject(w);
    const other = await newProject(w);
    const started = await workrooms.startTask(w.userId, {
      projectId: project.id,
      tool: "probe",
      kind: "probe",
      internal: true,
    });
    if ("refused" in started) throw new Error(started.refused);
    const opened = executor.take().find((command) => command.kind === "open");
    if (opened?.kind !== "open") throw new Error("not opened");
    await executor.hooks.opened(opened.room);
    const begun = executor.take().find((command) => command.kind === "startTask");
    if (begun?.kind !== "startTask") throw new Error("not started");
    await executor.hooks.taskStarted(begun.task);
    return {
      project: project.id,
      other: other.id,
      room: opened.room,
      task: begun.task,
      grant: opened.launch.grant,
      token: begun.launch.token,
    };
  };

  const hello = (project: string, create = false) =>
    encodeSyncMessage({
      t: "hello",
      v: SYNC_PROTOCOL,
      project,
      after: 0,
      device: "ai",
      window: "w1",
      editor: "test",
      ...(create && { create: { name: "新的", projectId: "x" }, payload: new Uint8Array() }),
    } as Parameters<typeof encodeSyncMessage>[0]);

  test("the grant syncs its project, answered only with the protocol of syncing, and nothing else", async () => {
    const room = await workroom();
    const sync = `${base}/api/sync`;
    const offered = ["aq-sync-1", `aq-grant.${room.grant}`];
    // From elsewhere, or without the protocol of syncing: no.
    expect((await open(sync, { origin: "https://example.com" }, offered)).status).toBe(403);
    expect((await open(sync, { origin: ORIGIN }, [`aq-grant.${room.grant}`])).status).toBe(400);
    const own = await open(sync, { origin: ORIGIN }, offered);
    expect(own.protocol).toBe("aq-sync-1");
    own.socket.send(hello(room.project));
    await until(() => own.sync.length > 0);
    expect(own.sync[0]).toMatchObject({ t: "welcome" });
    own.socket.close();
    // Another project of the same person is not there for it, and nothing is made.
    const other = await open(sync, { origin: ORIGIN }, offered);
    other.socket.send(hello(room.other));
    expect((await other.closed).code).toBe(SYNC_CLOSE.missing);
    const making = await open(sync, { origin: ORIGIN }, offered);
    making.socket.send(hello("a-new-one-of-cloud-ai", true));
    expect((await making.closed).code).toBe(SYNC_CLOSE.protocol);
    // A grant that is none, or a task's token in its place.
    for (const wrong of [`aqw_${"A".repeat(43)}`, room.token]) {
      const refused = await open(sync, { origin: ORIGIN }, ["aq-sync-1", `aq-grant.${wrong}`]);
      expect((await refused.closed).code).toBe(SYNC_CLOSE.signedOut);
    }
  });

  test("the page of a workroom syncs with 4 connections at most, which are not its person's", async () => {
    const room = await workroom();
    const offered = ["aq-sync-1", `aq-grant.${room.grant}`];
    const four = [];
    for (let n = 0; n < 4; n += 1)
      four.push(await open(`${base}/api/sync`, { origin: ORIGIN }, offered));
    const fifth = await open(`${base}/api/sync`, { origin: ORIGIN }, offered);
    expect((await fifth.closed).code).toBe(SYNC_CLOSE.tooMany);
    for (const each of four) each.socket.close();
  });

  test("the page's channel: from this site, with the grant, answered without it", async () => {
    const room = await workroom();
    const page = `${base}/api/ai/page`;
    const offered = ["aq-ai-page-1", `aq-grant.${room.grant}`];
    expect((await open(page, { origin: "https://example.com" }, offered)).status).toBe(403);
    expect((await open(page, {}, offered)).status).toBe(403);
    expect((await open(page, { origin: ORIGIN }, ["aq-ai-page-1"])).status).toBe(400);
    expect(
      (await open(page, { origin: ORIGIN }, ["aq-ai-page-1", `aq-grant.${room.token}`])).status,
    ).toBe(401);
    // Not in the address either: an address with it is no way in.
    expect(
      (await open(`${page}?grant=${room.grant}`, { origin: ORIGIN }, ["aq-ai-page-1"])).status,
    ).toBe(400);
    const good = await open(page, { origin: ORIGIN }, offered);
    expect(good.protocol).toBe("aq-ai-page-1");
    await until(() => good.texts.length > 0);
    expect(good.texts[0]).toMatchObject({
      t: "welcome",
      workroom: room.room,
      project: room.project,
      tasks: [{ task: room.task, tool: "probe" }],
    });
    good.socket.close();
  });

  test("the relay: only the task's token, never from a page; its calls reach the page and come back", async () => {
    const room = await workroom();
    const relay = `${base}/api/ai/relay`;
    const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
    expect((await open(relay, { ...bearer(room.token), origin: ORIGIN })).status).toBe(403);
    expect((await open(relay, bearer(room.grant))).status).toBe(401);
    expect((await open(relay, bearer(`aqt_${"A".repeat(43)}`))).status).toBe(401);
    expect((await open(relay, {})).status).toBe(401);
    expect((await open(`${relay}?token=${room.token}`, {})).status).toBe(401);

    const page = await open(`${base}/api/ai/page`, { origin: ORIGIN }, [
      "aq-ai-page-1",
      `aq-grant.${room.grant}`,
    ]);
    page.socket.send(
      JSON.stringify({ t: "hello", protocol: 1, editor: "test", toolset: "t", list: "l" }),
    );
    const tool = await open(relay, bearer(room.token));
    await until(() => tool.texts.length > 0);
    expect(tool.texts[0]).toMatchObject({
      t: "welcome",
      task: room.task,
      project: { id: room.project },
    });
    tool.socket.send(JSON.stringify({ t: "hello", protocol: 1, toolset: "t", list: "l" }));
    tool.socket.send(
      JSON.stringify({ t: "call", call: "c1", answer: "1", tool: "aq_project_status", args: {} }),
    );
    await until(() => page.texts.some((each) => (each as { t: string }).t === "call"));
    expect(page.texts.find((each) => (each as { t: string }).t === "call")).toMatchObject({
      call: `${room.task}.c1`,
      task: room.task,
      tool: "aq_project_status",
    });
    page.socket.send(
      JSON.stringify({
        t: "result",
        call: `${room.task}.c1`,
        result: { text: "rev 1", isError: false },
      }),
    );
    await until(() => tool.texts.length > 1);
    expect(tool.texts[1]).toEqual({
      t: "answer",
      call: "c1",
      result: { text: "rev 1", isError: false },
    });

    // The task ends: its tool's connection closes, and its token works no more.
    expect(await workrooms.stopTask(w.userId, room.task)).toBe(true);
    expect((await tool.closed).code).toBe(AI_CLOSE.ended);
    expect((await open(relay, bearer(room.token))).status).toBe(401);
    page.socket.close();
  });

  test("a workroom that closes takes its page and its sync along, and the grant works no more", async () => {
    const room = await workroom();
    const sync = await open(`${base}/api/sync`, { origin: ORIGIN }, [
      "aq-sync-1",
      `aq-grant.${room.grant}`,
    ]);
    sync.socket.send(hello(room.project));
    await until(() => sync.sync.length > 0);
    const page = await open(`${base}/api/ai/page`, { origin: ORIGIN }, [
      "aq-ai-page-1",
      `aq-grant.${room.grant}`,
    ]);
    const tool = await open(`${base}/api/ai/relay`, { authorization: `Bearer ${room.token}` });
    expect(await workrooms.closeWorkroom(w.userId, room.room)).toBe(true);
    await executor.hooks.closed(room.room);
    expect((await sync.closed).code).toBe(SYNC_CLOSE.signedOut);
    expect((await page.closed).code).toBe(AI_CLOSE.ended);
    expect((await tool.closed).code).toBe(AI_CLOSE.ended);
    expect(
      (
        await open(`${base}/api/ai/page`, { origin: ORIGIN }, [
          "aq-ai-page-1",
          `aq-grant.${room.grant}`,
        ])
      ).status,
    ).toBe(401);
  });
});
