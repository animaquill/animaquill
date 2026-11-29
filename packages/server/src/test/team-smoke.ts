import { randomBytes } from "node:crypto";
import { ProjectStore } from "@animaquill/core";
import { SYNC_PROTOCOL } from "@animaquill/host/sync";
import { createProject } from "@animaquill/schema";
import { connect, step } from "./smoke-support.ts";

/**
 * A run of a team's server as people deploy it (`npx animaquill --listen` in Docker, behind a
 * proxy that ends TLS, see deploy/ of this repository), from a browser's side, against the fake
 * GitHub of fake-github-server.ts: the sites answer by their names, with the sites the page is
 * to use in it; someone not on the list signs in through GitHub and gets no session; someone on it
 * does, with a `__Host-` cookie; "设置 › 服务器" names the callback URL the App has to have; a
 * project is made, changed, linked to a repository made on GitHub, and archived there by the
 * worker. Run again (SMOKE_SESSION, SMOKE_PROJECT) after the server started again: the session and
 * the project are there, with the change. For scripts/oss-compose-run of the platform's repository:
 *   SMOKE_EDITOR=https://… SMOKE_COMPOSITOR=https://… SMOKE_SCENE=https://… SMOKE_GITHUB=http://…
 *   SMOKE_PERSON=<id>.<login> SMOKE_STRANGER=<id>.<login> node src/test/team-smoke.ts
 * Ends with 0 where all went.
 */

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const editor = need("SMOKE_EDITOR");
const compositor = need("SMOKE_COMPOSITOR");
const scene = need("SMOKE_SCENE");
const github = need("SMOKE_GITHUB");
const person = need("SMOKE_PERSON");
const stranger = need("SMOKE_STRANGER");
const login = person.split(".")[1]!;
const SESSION = "__Host-aq_session";

const fail = (what: string): never => {
  throw new Error(what);
};

/** The cookies an answer sets, by name: the whole of each Set-Cookie. */
const setCookies = (response: Response) =>
  new Map(response.headers.getSetCookie().map((line) => [line.split("=")[0]!, line] as const));

/** What a cookie of signing in has to be on a site over HTTPS: `__Host-`, as browsers take it. */
const checkHostCookie = (line: string | undefined, name: string) => {
  if (!line) return fail(`no ${name} cookie`);
  const parts = line.split(";").map((part) => part.trim().toLowerCase());
  if (
    !line.startsWith(`${name}=`) ||
    !parts.includes("secure") ||
    !parts.includes("httponly") ||
    !parts.includes("path=/") ||
    parts.some((part) => part.startsWith("domain="))
  )
    fail(`the cookie is not one browsers keep as __Host-: ${line}`);
};

/** Through GitHub, as a browser goes: whoever `who` is there. The session cookie, if one is given. */
const signIn = async (who: string): Promise<string | undefined> => {
  const start = await fetch(`${editor}/api/auth/github/start?returnTo=%2F`, { redirect: "manual" });
  if (start.status !== 303) fail(`start: ${start.status} ${await start.text()}`);
  const loginCookie = setCookies(start).get("__Host-aq_login");
  checkHostCookie(loginCookie, "__Host-aq_login");
  const authorize = start.headers.get("location") ?? fail("start: nowhere to go");
  if (!authorize.startsWith(`${github}/login/oauth/authorize`))
    fail(`start: not to GitHub: ${authorize}`);
  // The fake GitHub sends back only to the callback URL the App has: the editor's site.
  const asked = await fetch(authorize, {
    redirect: "manual",
    headers: { cookie: `fake_user=${who}` },
  });
  const back =
    asked.headers.get("location") ?? fail(`GitHub: ${asked.status} ${await asked.text()}`);
  if (!back.startsWith(`${editor}/api/auth/github/callback?`)) fail(`GitHub: back to ${back}`);
  const came = await fetch(back, {
    redirect: "manual",
    headers: { cookie: loginCookie!.split(";")[0]! },
  });
  if (came.status !== 303) fail(`callback: ${came.status} ${await came.text()}`);
  const session = setCookies(came).get(SESSION);
  if (session === undefined) return undefined;
  checkHostCookie(session, SESSION);
  return session.split(";")[0]!.slice(SESSION.length + 1);
};

const headersOf = (session: string) => ({ cookie: `${SESSION}=${session}`, origin: editor });
const writing = (session: string) => ({
  ...headersOf(session),
  "x-animaquill": "1",
  "content-type": "application/json",
});
const openSocket = (session: string) =>
  connect(`${editor.replace(/^http/, "ws")}/api/sync`, headersOf(session));

const again = process.env["SMOKE_PROJECT"];
if (again) {
  // After the server started again: the same session, and the project with its change.
  const session = need("SMOKE_SESSION");
  const said = (await (
    await fetch(`${editor}/api/auth/session`, { headers: headersOf(session) })
  ).json()) as { status?: string };
  if (said.status !== "signedIn") fail(`signed out by the restart: ${JSON.stringify(said)}`);
  const socket = await openSocket(session);
  socket.send({
    t: "hello",
    v: SYNC_PROTOCOL,
    project: again,
    after: 0,
    device: "smoke",
    window: "w3",
    editor: "dev",
    payload: new Uint8Array(0),
  });
  await socket.until("synced");
  const read = ProjectStore.fromUpdates(
    socket.messages.flatMap((message) => (message.t === "update" ? [message.payload] : [])),
  );
  socket.socket.close();
  if (read.store?.exportFiles().files.get("code/smoke.js") !== "export const a = 1;\n")
    fail("after the restart, the change is not there");
  step("started again: still signed in, the project there with its change");
  process.exit(0);
}

// The sites, each by its name through the proxy: the editor's page says which sites it has.
const page = await fetch(`${editor}/`);
const html = await page.text();
if (page.status !== 200) fail(`the editor's page: ${page.status}`);
const meta = /<meta name="animaquill-sites" content="([^"]+)">/.exec(html)?.[1];
const sites = meta && (JSON.parse(meta.replaceAll("&#34;", '"')) as Record<string, unknown>);
if (
  !sites ||
  sites["editor"] !== editor ||
  sites["compositor"] !== compositor ||
  !(sites["scenes"] as string[]).includes(scene)
)
  fail(`the page does not say these sites: ${meta}`);
if (!html.includes('<meta name="animaquill-backend" content="listen">'))
  fail("the page does not say a team's server is there");
if (!page.headers.get("content-security-policy")?.includes(`frame-src ${compositor}`))
  fail("the editor's page has not its policy");
const sandbox = await fetch(`${compositor}/compositor.html`);
if (sandbox.status !== 200 || sandbox.headers.get("access-control-allow-origin") !== "*")
  fail(`the compositor's page: ${sandbox.status}`);
for (const other of [compositor, scene]) {
  const api = await fetch(`${other}/api/auth/session`);
  if (api.status !== 404) fail(`the API answers on ${other}: ${api.status}`);
}
step("the sites answer each by its name, the API only on the editor's");

// Someone GitHub knows who is not on the list: no session.
if ((await signIn(stranger)) !== undefined) fail("someone not on the list got a session");
step("someone not on the list is not signed in");

// The App installed on their account first, as people do before they make a repository with it:
// signing in finds the installation.
const installed = await fetch(`${github}/_fake/install?user=${person}`, { method: "POST" });
if (!installed.ok) fail(`the App is not installed: ${installed.status}`);
const session = (await signIn(person)) ?? fail("someone on the list got no session");
const who = (await (
  await fetch(`${editor}/api/auth/session`, { headers: headersOf(session) })
).json()) as { status?: string; user?: { login?: string } };
if (who.status !== "signedIn" || who.user?.login !== login)
  fail(`not signed in as ${login}: ${JSON.stringify(who)}`);
step(`signed in through GitHub as ${login}, with a __Host- cookie`);

const server = (await (
  await fetch(`${editor}/api/local/server`, { headers: headersOf(session) })
).json()) as { workspace?: { callback?: string; sameSite?: unknown; http?: boolean } };
if (server.workspace?.callback !== `${editor}/api/auth/github/callback`)
  fail(`"设置 › 服务器" does not name the callback URL: ${JSON.stringify(server.workspace)}`);
if (server.workspace?.http !== false || server.workspace.sameSite !== undefined)
  fail(`"设置 › 服务器" warns of what is not so: ${JSON.stringify(server.workspace)}`);
step("设置 › 服务器 names the callback URL the App needs");

const id = `team-${randomBytes(6).toString("hex")}`;
const store = ProjectStore.create(createProject({ name: "团队" }));
const updates: Uint8Array[] = [];
store.onLocalUpdate((update) => updates.push(update));
const made = await openSocket(session);
made.send({
  t: "hello",
  v: SYNC_PROTOCOL,
  project: id,
  after: 0,
  device: "smoke",
  window: "w1",
  editor: "dev",
  create: { name: "团队", projectId: store.getState().manifest.id },
  payload: store.encodeState(),
});
const synced = await made.until("synced");
store.execute({
  type: "file.write",
  params: { path: "code/smoke.js", text: "export const a = 1;\n" },
});
made.send({
  t: "push",
  id: 1,
  kind: "user",
  base: synced.head,
  at: Date.now(),
  window: "w1",
  behind: false,
  payload: updates[0]!,
});
await made.until("ack");
made.socket.close();
step(`made ${id} and changed it`);

const linked = await fetch(`${editor}/api/projects/${id}/repository`, {
  method: "POST",
  headers: writing(session),
  body: JSON.stringify({ create: { name: id } }),
});
if (linked.status !== 201) fail(`no repository: ${linked.status} ${await linked.text()}`);
await fetch(`${editor}/api/projects/${id}/archive`, {
  method: "POST",
  headers: writing(session),
  body: "{}",
});
let status: { repository?: { id?: number; place?: string }; lastArchive?: { sha: string } } = {};
for (let turn = 0; turn < 100 && !status.lastArchive; turn++) {
  if (turn > 0) await new Promise((resolve) => setTimeout(resolve, 2000));
  status = (await (
    await fetch(`${editor}/api/projects/${id}/repository`, { headers: headersOf(session) })
  ).json()) as typeof status;
}
if (status.repository?.place !== "github" || !status.lastArchive)
  fail(`not archived to GitHub: ${JSON.stringify(status)}`);
const files = (await (
  await fetch(`${github}/_fake/files?repo=${status.repository?.id}`)
).json()) as Record<string, string>;
if (files["code/smoke.js"] !== "export const a = 1;\n")
  fail(`GitHub has not the change: ${JSON.stringify(Object.keys(files))}`);
step(`archived to GitHub by the worker: ${status.lastArchive?.sha}`);
process.stdout.write(`SMOKE_SESSION=${session}\nSMOKE_PROJECT=${id}\n`);
step("done");
process.exit(0);
