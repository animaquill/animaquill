import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { BRIDGE_PROTOCOL, readMessage, toPage } from "@animaquill/tools";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { editorSite, runningEditor } from "./editor-site.ts";
import { IdentityRefused, KEY_FILE, loadIdentity, type RelayIdentity } from "./identity.ts";
import { ElectedLink } from "./link.ts";
import { OFFICIAL_EDITOR, allowOrigin, allowedOrigins } from "./origins.ts";
import { openCommand, opensAsPage } from "../open-browser.ts";
import { peerProof } from "./peer.ts";
import { rememberOrigin } from "./state.ts";
import { admit, openWaitOf, PAGE_WAIT_MS, WAIT_GIVE_UP_MS } from "./relay.ts";
import { FakePage, cleanUp, sampleFolder, storeOf, tempFolder } from "./test-support.ts";
import { ownerOf } from "./uid.ts";

/**
 * The relay of AI tools on this computer: who it lets in, how the processes of one user agree on one, and that a call goes once.
 */

const links: ElectedLink[] = [];
afterEach(async () => {
  await Promise.all(links.splice(0).map((link) => link.close()));
  cleanUp();
});

let nextPorts = 22_100 + (process.pid % 40) * 10;
const portsOfTest = () => {
  nextPorts += 10;
  return { first: nextPorts, count: 3 };
};

const ORIGIN = "https://editor.test";

async function linkOf(identity: RelayIdentity, ports: { first: number; count: number }) {
  const link = new ElectedLink({
    identity,
    allowed: await allowedOrigins(tempFolder(), [ORIGIN]),
    toolset: "t",
    list: "l",
    ports,
  });
  links.push(link);
  await link.start();
  return link;
}

const request = (headers: Record<string, string>, url = "/page?nonce=x", remotePort = 1) =>
  ({ headers, url, socket: { remotePort } }) as unknown as IncomingMessage;

describe("who the relay lets in", () => {
  it("takes pages of allowed origins at 127.0.0.1 or localhost by its port, and nothing else", async () => {
    const allowed = await allowedOrigins(tempFolder(), [ORIGIN]);
    const own = async () => true;
    const page = { host: "127.0.0.1:47300", origin: ORIGIN };
    expect(await admit(request(page), 47_300, allowed, own)).toEqual({
      kind: "page",
      origin: ORIGIN,
    });
    expect(
      await admit(request({ ...page, host: "localhost:47300" }), 47_300, allowed, own),
    ).toMatchObject({ kind: "page" });
    // DNS rebinding: another name that leads here.
    expect(await admit(request({ ...page, host: "evil.test:47300" }), 47_300, allowed, own)).toBe(
      "host",
    );
    expect(await admit(request({ ...page, host: "127.0.0.1:47301" }), 47_300, allowed, own)).toBe(
      "host",
    );
    expect(
      await admit(request({ ...page, origin: "https://evil.test" }), 47_300, allowed, own),
    ).toBe("origin");
    expect(await admit(request({ host: page.host }), 47_300, allowed, own)).toBe("origin");
    expect(await admit(request(page, "/other"), 47_300, allowed, own)).toBe("path");
    // Another user of this computer.
    expect(await admit(request(page), 47_300, allowed, async () => false)).toBe("user");
    // A peer comes without Origin: every page has one.
    expect(await admit(request({ host: page.host }, "/peer"), 47_300, allowed, own)).toEqual({
      kind: "peer",
    });
    expect(await admit(request(page, "/peer"), 47_300, allowed, own)).toBe("origin");
  });

  it("takes the editor of npx animaquill, but not the sites of its scenes", async () => {
    const allowed = await allowedOrigins(tempFolder());
    expect(allowed.has("http://animaquill.localhost:7651")).toBe(true);
    expect(allowed.has("http://animaquill.localhost:9000")).toBe(true);
    expect(allowed.has("http://animaquill-scene-0.localhost:7651")).toBe(false);
    expect(allowed.has("http://animaquill-sandbox.localhost:7651")).toBe(false);
    expect(allowed.has("http://localhost:7651")).toBe(false);
    expect(allowed.has("null")).toBe(false);
    expect(allowed.has(undefined)).toBe(false);
  });

  it("takes the official editor site by default, that exact origin and nothing around it", async () => {
    const allowed = await allowedOrigins(tempFolder());
    const host = new URL(OFFICIAL_EDITOR).host;
    expect(allowed.has(OFFICIAL_EDITOR)).toBe(true);
    expect(allowed.has(`https://evil.${host}`)).toBe(false);
    expect(allowed.has(`https://${host}.evil.test`)).toBe(false);
    expect(allowed.has(`http://${host}`)).toBe(false);
    expect(allowed.has(`${OFFICIAL_EDITOR}:8443`)).toBe(false);
    expect(allowed.added).toEqual([]);
  });

  it("keeps an origin that people allow, for every process after", async () => {
    const home = tempFolder();
    expect(await allowOrigin(home, "https://aq.example.test/start?x=1")).toBe(
      "https://aq.example.test",
    );
    await expect(allowOrigin(home, "file:///x")).rejects.toThrow(/no address/);
    expect((await allowedOrigins(home)).has("https://aq.example.test")).toBe(true);
  });

  it("tells the user of a connection from /proc/net/tcp", async () => {
    const folder = tempFolder();
    const file = join(folder, "tcp");
    writeFileSync(
      file,
      [
        "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
        "   0: 0100007F:B8D4 0100007F:9C40 01 00000000:00000000 00:00000000 00000000  1001        0 1",
        "   1: 0100007F:9C40 0100007F:B8D4 01 00000000:00000000 00:00000000 00000000  1000        0 2",
      ].join("\n"),
    );
    // The other end is the socket at its port, connected to ours.
    expect(await ownerOf(0x9c40, 0xb8d4, [file])).toBe(1001);
    expect(await ownerOf(0x9c40, 0x1234, [file])).toBeUndefined();
    // The same ports at another loopback address are somebody else's connection.
    writeFileSync(
      file,
      [
        "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
        "   0: 0200007F:B8D4 0100007F:9C40 01 00000000:00000000 00:00000000 00000000  1001        0 1",
      ].join("\n"),
    );
    expect(await ownerOf(0x9c40, 0xb8d4, [file])).toBeUndefined();
  });
});

describe("the identity", () => {
  it("is made once, for this user only, and a key others can read is refused", async () => {
    const home = tempFolder();
    const [a, b] = await Promise.all([loadIdentity(home), loadIdentity(home)]);
    expect(a.publicKey).toBe(b.publicKey);
    expect(b.checks("x", a.mac("x"))).toBe(true);
    if (process.platform !== "win32") {
      chmodSync(join(home, KEY_FILE), 0o644);
      await expect(loadIdentity(home)).rejects.toBeInstanceOf(IdentityRefused);
    }
  });
});

describe("the processes of one user", { timeout: 30_000 }, () => {
  it("agree on one relay; another user's process is no peer, and gets a port of its own", async () => {
    const ports = portsOfTest();
    const identity = await loadIdentity(tempFolder());
    const first = await linkOf(identity, ports);
    const second = await linkOf(identity, ports);
    expect(first.role).toEqual({ kind: "relay", port: ports.first });
    expect(second.role).toEqual({ kind: "peer", port: ports.first });
    // Another key: the relay does not take it, and it does not take the relay.
    const stranger = await linkOf(await loadIdentity(tempFolder()), ports);
    expect(stranger.role).toEqual({ kind: "relay", port: ports.first + 1 });
  });

  it("refuses a peer that cannot prove the key, before it hears anything of it", async () => {
    const ports = portsOfTest();
    await linkOf(await loadIdentity(tempFolder()), ports);
    const ws = new WebSocket(`ws://127.0.0.1:${ports.first}/peer`);
    const said: string[] = [];
    ws.on("message", (data) => {
      said.push(String(data));
      ws.send(JSON.stringify({ t: "peer-auth", nonce: "n".repeat(20), mac: "forged" }));
    });
    const code = await new Promise<number>((resolve) => ws.on("close", resolve));
    expect(code).toBe(1008);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/peer-hello/);
  });

  it("send a call again once the relay changed, which the page answers once", async () => {
    const ports = portsOfTest();
    const identity = await loadIdentity(tempFolder());
    const relay = await linkOf(identity, ports);
    const peer = await linkOf(identity, ports);
    const root = sampleFolder();
    const store = await storeOf(root);
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "p1", id: "x", name: "宣传片" },
      page: "page-1",
    });
    await page.connect();
    peer.session({ session: "s", target: { kind: "front" }, since: 0 });
    const operations = [
      {
        op: "clip.add",
        timeline: "main",
        track: "track_video",
        id: "clip_once",
        start: "31",
        duration: "4",
        source: { kind: "scene", scene: "title" },
      },
    ];
    const read = { call: "s-0", session: "s", answer: "0", tool: "aq_timeline_read" };
    await peer.call({ ...read, args: { timeline: "main" } });
    const call = { call: "s-1", session: "s", answer: "1", tool: "aq_edit", args: { operations } };
    const done = await peer.call(call);
    expect(done.kind === "result" && done.result.isError).toBe(false);
    expect(done.kind === "result" && done.bound.project.name).toBe("宣传片");
    // The same call again, as after the relay changed: answered as before, not done twice.
    await relay.close();
    // The same page connects again, to whichever of them is the relay now.
    let back = false;
    for (let tries = 0; tries < 50 && !back; tries += 1) {
      back = await page.connect().then(
        () => true,
        () => new Promise<boolean>((wait) => setTimeout(() => wait(false), 100)),
      );
    }
    expect(peer.role?.kind).toBe("relay");
    const twice = await peer.call(call);
    expect(twice.kind === "result" && twice.result).toEqual(done.kind === "result" && done.result);
    page.close();
    store.destroy();
  });
});

describe("the relay at its edges", { timeout: 30_000 }, () => {
  it("binds a session on the project in front at its first call, not at its start", async () => {
    const ports = portsOfTest();
    const link = await linkOf(await loadIdentity(tempFolder()), ports);
    const storeA = await storeOf(sampleFolder());
    const storeB = await storeOf(sampleFolder());
    const a = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store: storeA,
      frontAt: 1_000,
      project: { key: "A", id: "a", name: "项目A" },
      page: "pa",
    });
    await a.connect();
    link.session({ session: "s", target: { kind: "front" }, since: 0 });
    await new Promise((done) => setTimeout(done, 300));
    // The user now works in B, which is in front.
    const b = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store: storeB,
      frontAt: 2_000,
      project: { key: "B", id: "b", name: "项目B" },
      page: "pb",
    });
    await b.connect();
    // What B says it has open reaches the relay.
    await new Promise((done) => setTimeout(done, 300));
    const answer = await link.call({
      call: "s-1",
      session: "s",
      answer: "1",
      tool: "aq_project_status",
      args: {},
    });
    expect(answer.kind === "result" && answer.bound.project.name).toBe("项目B");
    a.close();
    b.close();
    storeA.destroy();
    storeB.destroy();
  });

  it("lets a peer go that says what it cannot, and stays up for the others", async () => {
    const ports = portsOfTest();
    const identity = await loadIdentity(tempFolder());
    const relay = await linkOf(identity, ports);
    // A peer of the same user, proving the key, then sending what no version sends.
    const ws = new WebSocket(`ws://127.0.0.1:${ports.first}/peer`);
    const nonce = "n".repeat(20);
    const closed = new Promise<number>((resolve) => ws.on("close", resolve));
    ws.on("message", (data) => {
      const message = JSON.parse(String(data)) as { t: string; nonce?: string };
      if (message.t === "peer-hello") {
        ws.send(
          JSON.stringify({
            t: "peer-auth",
            nonce,
            protocol: BRIDGE_PROTOCOL,
            mac: identity.mac(peerProof(message.nonce ?? "", ports.first)),
          }),
        );
      } else if (message.t === "peer-ok") {
        ws.send(JSON.stringify({ t: "session", info: { session: 5 } }));
      }
    });
    expect(await closed).toBe(1008);
    // Another peer still gets in.
    const other = await linkOf(identity, ports);
    expect(relay.role?.kind).toBe("relay");
    expect(other.role).toEqual({ kind: "peer", port: ports.first });
  });

  it("takes no proof of the key that was made for another port", async () => {
    const ports = portsOfTest();
    const identity = await loadIdentity(tempFolder());
    await linkOf(identity, ports);
    const ws = new WebSocket(`ws://127.0.0.1:${ports.first}/peer`);
    const closed = new Promise<number>((resolve) => ws.on("close", resolve));
    ws.on("message", (data) => {
      const message = JSON.parse(String(data)) as { t: string; nonce?: string };
      if (message.t !== "peer-hello") return;
      ws.send(
        JSON.stringify({
          t: "peer-auth",
          nonce: "n".repeat(20),
          protocol: BRIDGE_PROTOCOL,
          mac: identity.mac(peerProof(message.nonce ?? "", ports.first + 1)),
        }),
      );
    });
    expect(await closed).toBe(1008);
  });
});

describe("a site added while the relay runs", { timeout: 30_000 }, () => {
  it("connects without restarting it, and the relay says at /ping whether it takes a site", async () => {
    const ports = portsOfTest();
    const home = tempFolder();
    const link = new ElectedLink({
      identity: await loadIdentity(home),
      allowed: await allowedOrigins(home),
      toolset: "t",
      list: "l",
      ports,
    });
    links.push(link);
    await link.start();
    const ping = async (origin?: string) => {
      const response = await fetch(`http://127.0.0.1:${ports.first}/ping`, {
        ...(origin && { headers: { origin } }),
      });
      return {
        status: response.status,
        body: response.status === 200 ? await response.json() : undefined,
      };
    };
    expect(await ping(ORIGIN)).toEqual({ status: 200, body: { relay: true, allowed: false } });
    // Nothing for a request that is no page's.
    expect((await ping()).status).toBe(404);
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "p", id: "x", name: "x" },
    });
    await expect(page.connect()).rejects.toThrow();
    await allowOrigin(home, ORIGIN);
    expect(await ping(ORIGIN)).toEqual({
      status: 200,
      body: { relay: true, allowed: true, protocol: BRIDGE_PROTOCOL },
    });
    await page.connect();
    page.close();
    store.destroy();
  });
});

describe("a call that waited at a relay that went", { timeout: 30_000 }, () => {
  it("goes to the next relay as it is, and runs: it ran nowhere", async () => {
    const ports = portsOfTest();
    const identity = await loadIdentity(tempFolder());
    const relay = await linkOf(identity, ports);
    const peer = await linkOf(identity, ports);
    peer.session({ session: "s", target: { kind: "front" }, since: 0 });
    // No page yet: the call waits at the relay, which goes.
    const call = peer.call({
      call: "s-1",
      session: "s",
      answer: "1",
      tool: "aq_file_write",
      args: { path: "code/waited.js", text: "export const a = 1;\n" },
    });
    await new Promise((done) => setTimeout(done, 300));
    await relay.close();
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "p1", id: "x", name: "宣传片" },
    });
    for (let tries = 0; tries < 50 && !page.key; tries += 1) {
      await page.connect().catch(() => new Promise((wait) => setTimeout(wait, 100)));
    }
    const answer = await call;
    expect(answer.kind === "result" && answer.result.text).not.toMatch(/outcome-unknown/);
    expect(answer.kind === "result" && answer.result.isError).toBe(false);
    expect(store.getState().files["code/waited.js"]).toContain("a = 1");
    page.close();
    store.destroy();
  });
});

describe("a call that finds no editor", { timeout: 30_000 }, () => {
  async function opener(
    home: string,
    ports: { first: number; count: number },
    running?: string,
    opens = true,
  ) {
    const opened: string[] = [];
    const link = new ElectedLink({
      identity: await loadIdentity(home),
      allowed: await allowedOrigins(home, [ORIGIN]),
      toolset: "t",
      list: "l",
      ports,
      home,
      version: "1.2.3",
      open: async (url) => {
        opened.push(url);
        return opens;
      },
      running: async () => running,
      openWaitMs: 300,
      giveUpMs: 1_500,
    });
    links.push(link);
    await link.start();
    return { link, opened };
  }
  const folderTarget = {
    kind: "folder" as const,
    id: "proj_1",
    name: "宣传片",
    root: "/x",
    probe: { path: ".animaquill/mcp/probe-s.json", nonce: "n" },
  };
  const call = (n: number) => ({
    call: `s-${n}`,
    session: "s",
    answer: String(n),
    tool: "aq_project_status",
    args: {},
  });

  it("opens the editor of the last site once, on the folder's project, and gives up in the end", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const { link, opened } = await opener(home, portsOfTest());
    link.session({ session: "s", target: folderTarget, since: 0 });
    const said: string[] = [];
    const first = await link.call(call(1), undefined, { progress: (text) => said.push(text) });
    const url = `${ORIGIN}/?open=proj_1&name=%E5%AE%A3%E4%BC%A0%E7%89%87`;
    expect(first).toEqual({ kind: "opening", name: "宣传片", how: "opened", url });
    expect(opened).toEqual([url]);
    // What it waits for, all along.
    expect(said[0]).toMatch(/looking for an AnimaQuill editor that has "宣传片" open/);
    expect(said[1]).toMatch(/opening the AnimaQuill editor on "宣传片": https/);
    // Once a session.
    expect(await link.call(call(2))).toEqual({ ...first, still: "before" });
    expect(opened).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 1_600));
    expect(await link.call(call(3))).toEqual({ kind: "no-page", gaveUp: true, url });
  });

  it("waits as long as the AI tool gives a call, for people to choose the folder the first time", () => {
    const seconds = (name?: string) => {
      const wait = openWaitOf(name === undefined ? undefined : { name, version: "1" });
      return (PAGE_WAIT_MS + wait) / 1000;
    };
    // What each gives a call: Claude Code 120 seconds, Codex 60, others maybe no more than 30.
    expect(seconds("claude-code")).toBeGreaterThan(60);
    expect(seconds("claude-code")).toBeLessThan(110);
    for (const name of ["claude-ai", "codex-mcp-client"]) {
      expect(seconds(name)).toBeGreaterThan(40);
      expect(seconds(name)).toBeLessThan(55);
    }
    for (const other of ["cursor-vscode", "Visual Studio Code", undefined]) {
      expect(seconds(other)).toBeLessThan(25);
    }
    expect(openWaitOf({ name: "claude-code", version: "1" })).toBeLessThan(WAIT_GIVE_UP_MS);
  });

  it("says at once that the browser could not be opened, to a peer too, and never that it is", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const ports = portsOfTest();
    const { link, opened } = await opener(home, ports, undefined, false);
    const peer = await opener(home, ports);
    expect(peer.link.role?.kind).toBe("peer");
    link.session({ session: "s", target: folderTarget, since: 0 });
    const url = `${ORIGIN}/?open=proj_1&name=%E5%AE%A3%E4%BC%A0%E7%89%87`;
    const failed = { kind: "opening", name: "宣传片", how: "opened", still: "failed", url };
    const started = Date.now();
    expect(await link.call(call(1))).toEqual(failed);
    // After what it looks for one that is there: `openWaitMs` is not waited for.
    expect(Date.now() - started).toBeLessThan(5_290);
    expect(await link.call(call(2))).toEqual(failed);
    peer.link.session({ session: "p", target: folderTarget, since: 0 });
    expect(await peer.link.call({ ...call(1), call: "p-1", session: "p" })).toEqual(failed);
    expect([...opened, ...peer.opened]).toEqual([url]);
  });

  it("opens the editor itself for a session without any project, once, and takes what is opened there", async () => {
    const ports = portsOfTest();
    const { link, opened } = await opener(tempFolder(), ports);
    link.session({ session: "s", target: { kind: "front" }, since: 0 });
    const url = `${OFFICIAL_EDITOR}/`;
    expect(await link.call(call(1))).toEqual({ kind: "opening", name: "", how: "opened", url });
    expect(await link.call(call(2))).toMatchObject({ kind: "opening", still: "before", url });
    expect(opened).toEqual([url]);
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "p", id: "x", name: "宣传片" },
    });
    await page.connect();
    expect((await link.call(call(3))).kind).toBe("result");
    page.close();
    store.destroy();
  });

  it("opens the official site where none connected ever, or the last one is not allowed now", async () => {
    const official = `${OFFICIAL_EDITOR}/?open=proj_1&name=%E5%AE%A3%E4%BC%A0%E7%89%87`;
    const home = tempFolder();
    await rememberOrigin(home, "https://elsewhere.test");
    for (const each of [home, tempFolder()]) {
      const { link, opened } = await opener(each, portsOfTest());
      link.session({ session: "s", target: folderTarget, since: 0 });
      expect(await link.call(call(1))).toMatchObject({ kind: "opening", url: official });
      expect(opened).toEqual([official]);
    }
  });

  it("opens the editor of `npx animaquill` where that runs, before any other", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const here = "http://animaquill.localhost:7651";
    const { link, opened } = await opener(home, portsOfTest(), here);
    link.session({ session: "s", target: folderTarget, since: 0 });
    await link.call(call(1));
    expect(opened).toEqual([`${here}/?open=proj_1&name=%E5%AE%A3%E4%BC%A0%E7%89%87`]);
  });

  it("opens nothing and waits for nothing for a call that only reads, and says where it opens", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const { link, opened } = await opener(home, portsOfTest());
    link.session({ session: "s", target: folderTarget, since: 0 });
    // The first may wait for a page that is on its way to a new relay.
    await link.call({ ...call(1), reads: true });
    const started = Date.now();
    expect(await link.call({ ...call(2), reads: true })).toEqual({
      kind: "no-page",
      url: `${ORIGIN}/?open=proj_1&name=%E5%AE%A3%E4%BC%A0%E7%89%87`,
    });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(opened).toEqual([]);
  });

  it("waits for what a page that just connected has open, also for a call that only reads", async () => {
    const ports = portsOfTest();
    const { link } = await opener(tempFolder(), ports);
    link.session({ session: "s", target: folderTarget, since: 0 });
    // One that changes something waited in vain before, for longer than the relay itself is new.
    expect((await link.call(call(0))).kind).toBe("opening");
    await new Promise((done) => setTimeout(done, 200));
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      sayAfterMs: 400,
      folder: folderTarget.root,
      project: { key: "p", id: folderTarget.id, name: "宣传片" },
      finds: true,
    });
    await page.connect();
    expect((await link.call({ ...call(1), reads: true })).kind).toBe("result");
    page.close();
    store.destroy();
  });

  it("names an editor of another version, to a peer too, and opens no second one", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const ports = portsOfTest();
    const { link, opened } = await opener(home, ports);
    const peer = await opener(home, ports);
    expect(peer.link.role?.kind).toBe("peer");
    for (const [protocol, version] of [
      [BRIDGE_PROTOCOL + 1, "9.1.0"],
      [BRIDGE_PROTOCOL - 1, "0.9.0"],
    ] as const) {
      const ws = new WebSocket(
        `ws://127.0.0.1:${ports.first}/page?nonce=${"n".repeat(20)}&protocol=${protocol}&version=${version}`,
        { origin: ORIGIN },
      );
      const hello = new Promise<string>((done) => ws.once("message", (data) => done(String(data))));
      const closed = new Promise<number>((done) => ws.once("close", done));
      // The page hears which version this is before it is let go.
      expect(readMessage(toPage, await hello)).toMatchObject({
        t: "hello",
        protocol: BRIDGE_PROTOCOL,
        version: "1.2.3",
      });
      expect(await closed).toBe(1008);
      for (const [index, each] of [link, peer.link].entries()) {
        const session = `s${index}${protocol}`;
        each.session({ session, target: folderTarget, since: 0 });
        expect(await each.call({ ...call(1), call: `${session}-1`, session })).toEqual({
          kind: "no-page",
          url: `${ORIGIN}/?open=proj_1&name=%E5%AE%A3%E4%BC%A0%E7%89%87`,
          mismatch: { origin: ORIGIN, protocol, version },
        });
      }
    }
    expect([...opened, ...peer.opened]).toEqual([]);
  });

  it("names no editor of another version once one that fits is connected, also after it went", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const ports = portsOfTest();
    const { link } = await opener(home, ports);
    const old = async () => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${ports.first}/page?nonce=${"n".repeat(20)}&protocol=${BRIDGE_PROTOCOL - 1}&version=0.9.0`,
        { origin: ORIGIN },
      );
      await new Promise((done) => ws.once("close", done));
    };
    await old();
    link.session({ session: "s", target: folderTarget, since: 0 });
    expect(await link.call(call(1))).toMatchObject({ mismatch: { version: "0.9.0" } });
    // The user reloaded it, and it has another project open: it is asked for this one.
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "other", id: "o", name: "别的" },
    });
    await page.connect();
    expect(await link.call(call(2))).toMatchObject({ kind: "opening", how: "asked" });
    // A tab left behind tries again now and then.
    await old();
    expect(await link.call(call(3))).toMatchObject({ kind: "opening", how: "asked" });
    page.close();
    store.destroy();
  });

  it("forgets the editor of another version as one of its site that fits connects", async () => {
    const ports = portsOfTest();
    const { link } = await opener(tempFolder(), ports);
    const ws = new WebSocket(
      `ws://127.0.0.1:${ports.first}/page?nonce=${"n".repeat(20)}&protocol=${BRIDGE_PROTOCOL - 1}&version=0.9.0`,
      { origin: ORIGIN },
    );
    await new Promise((done) => ws.once("close", done));
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "other", id: "o", name: "别的" },
    });
    await page.connect();
    page.close();
    link.session({ session: "s", target: folderTarget, since: 0 });
    expect((await link.call({ ...call(1), reads: true })) as object).not.toHaveProperty("mismatch");
    store.destroy();
  });

  it("tells the pages that are open, and opens nothing, where there are some", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const ports = portsOfTest();
    const { link, opened } = await opener(home, ports);
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "other", id: "o", name: "别的" },
    });
    await page.connect();
    link.session({ session: "s", client: { name: "claude-code" }, target: folderTarget, since: 0 });
    expect((await link.call(call(1))).kind).toBe("opening");
    expect(opened).toEqual([]);
    const waiting = page.received.map((raw) => JSON.parse(raw)).filter(({ t }) => t === "waiting");
    expect(waiting.at(-1)?.waiting).toMatchObject([
      { id: "proj_1", name: "宣传片", clients: [{ name: "claude-code" }] },
    ]);
    page.close();
    store.destroy();
  });

  it("says a page has the project and is not let at its folder", async () => {
    const home = tempFolder();
    const ports = portsOfTest();
    const { link } = await opener(home, ports);
    const store = await storeOf(sampleFolder());
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "f1", id: "proj_1", name: "宣传片" },
      serving: false,
      blocked: "needs-permission",
    });
    await page.connect();
    link.session({ session: "s", target: folderTarget, since: 0 });
    expect(await link.call(call(1))).toEqual({ kind: "needs-permission", name: "宣传片" });
    page.close();
    store.destroy();
  });
});

describe("the site an editor opens on", () => {
  const site = async (home: string, options: { editor?: string; running?: string } = {}) =>
    editorSite({
      home,
      allowed: await allowedOrigins(home, [ORIGIN]),
      ...(options.editor && { editor: options.editor }),
      running: async () => options.running,
    });

  it("is the running one, the one named, the last one, or the official one", async () => {
    const home = tempFolder();
    expect(await site(home)).toBe(OFFICIAL_EDITOR);
    // One of `npx animaquill` that does not run any more would open on nothing.
    await rememberOrigin(home, "http://animaquill.localhost:7651");
    expect(await site(home)).toBe(OFFICIAL_EDITOR);
    await rememberOrigin(home, ORIGIN);
    expect(await site(home)).toBe(ORIGIN);
    // Named, and not one that may connect: not opened.
    expect(await site(home, { editor: "https://named.test" })).toBe(ORIGIN);
    await allowOrigin(home, "https://named.test");
    expect(await site(home, { editor: "https://named.test/x" })).toBe("https://named.test");
    expect(await site(home, { running: "http://animaquill.localhost:7651" })).toBe(
      "http://animaquill.localhost:7651",
    );
  });

  it("finds the editor of `npx animaquill` at the port it had last", async () => {
    const seen: (string | undefined)[] = [];
    const server = createServer((asked, response) => {
      seen.push(asked.headers.host);
      response.end("{}");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const editor = `http://animaquill.localhost:${port}`;
    expect(await runningEditor(editor)).toBe(editor);
    expect(seen).toEqual([`animaquill.localhost:${port}`]);
    await new Promise((done) => server.close(done));
    expect(await runningEditor(editor)).toBeUndefined();
  });
});

describe("opening the browser", () => {
  it("opens pages of sites and of this computer, and nothing else", () => {
    expect(opensAsPage(`${OFFICIAL_EDITOR}/?open=a`)).toBe(true);
    expect(opensAsPage("http://animaquill.localhost:7651/")).toBe(true);
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "calc.exe", "ms-settings:"])
      expect(opensAsPage(url), url).toBe(false);
  });

  it("gives the address as one argument, through no shell, on every system", () => {
    const url = "https://editor.test/?open=a&b=c";
    expect(openCommand(url, "win32", undefined)).toEqual({
      command: "rundll32.exe",
      args: ["url.dll,FileProtocolHandler", url],
    });
    expect(openCommand(url, "darwin", undefined)).toEqual({ command: "open", args: [url] });
    expect(openCommand(url, "linux", undefined)).toEqual({ command: "xdg-open", args: [url] });
    expect(openCommand(url, "linux", "/opt/fake")).toEqual({ command: "/opt/fake", args: [url] });
  });
});

describe("the notice that a project waits", { timeout: 30_000 }, () => {
  const ORIGIN2 = "https://other.test";
  async function opener(home: string, ports: { first: number; count: number }) {
    const link = new ElectedLink({
      identity: await loadIdentity(home),
      allowed: await allowedOrigins(home, [ORIGIN, ORIGIN2]),
      toolset: "t",
      list: "l",
      ports,
      home,
      open: async () => true,
      running: async () => undefined,
      openWaitMs: 300,
      giveUpMs: 1_500,
    });
    links.push(link);
    await link.start();
    return link;
  }
  const waitingIn = (page: FakePage) =>
    page.received
      .map((raw) => JSON.parse(raw) as { t: string; waiting?: unknown[] })
      .filter(({ t }) => t === "waiting")
      .at(-1)?.waiting;
  const call = (n: number) => ({
    call: `s-${n}`,
    session: "s",
    answer: String(n),
    tool: "aq_project_status",
    args: {},
  });

  it("takes the notice away once the project is open, with no call after", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const ports = portsOfTest();
    const link = await opener(home, ports);
    const store = await storeOf(sampleFolder());
    const other = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "other", id: "o", name: "别的" },
    });
    await other.connect();
    // The folder the AI tool works on, with what tells the editor which one it is.
    const root = sampleFolder();
    mkdirSync(join(root, ".animaquill/mcp"), { recursive: true });
    writeFileSync(join(root, ".animaquill/mcp/probe-s.json"), JSON.stringify({ nonce: "n" }));
    link.session({
      session: "s",
      client: { name: "claude-code" },
      target: {
        kind: "folder",
        id: "proj_1",
        name: "宣传片",
        root,
        probe: { path: ".animaquill/mcp/probe-s.json", nonce: "n" },
      },
      since: 0,
    });
    expect((await link.call(call(1))).kind).toBe("opening");
    expect(waitingIn(other)).toHaveLength(1);
    // People open it: the notice goes, though the AI tool calls nothing.
    const store2 = await storeOf(root);
    const page2 = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store: store2,
      folder: root,
      project: { key: "f1", id: "proj_1", name: "宣传片" },
    });
    await page2.connect();
    await new Promise((done) => setTimeout(done, 1_000));
    expect(waitingIn(other)).toEqual([]);
    other.close();
    page2.close();
    store.destroy();
    store2.destroy();
  });

  it("takes the notice away once it waited as long as it does, with no call after", async () => {
    const home = tempFolder();
    await rememberOrigin(home, ORIGIN);
    const ports = portsOfTest();
    const link = await opener(home, ports);
    const store = await storeOf(sampleFolder());
    const other = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      project: { key: "other", id: "o", name: "别的" },
    });
    await other.connect();
    link.session({
      session: "s",
      target: {
        kind: "folder",
        id: "proj_1",
        name: "宣传片",
        root: "/x",
        probe: { path: ".animaquill/mcp/probe-s.json", nonce: "n" },
      },
      since: 0,
    });
    await link.call(call(1));
    expect(waitingIn(other)).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 1_800));
    expect(waitingIn(other)).toEqual([]);
    other.close();
    store.destroy();
  });
});
