import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { writePack } from "../archive/move/pack.ts";
import { FakeGitHub, type FakeDelivery } from "./fake-github.ts";

/**
 * The fake GitHub of fake-github.ts as a server, for browser tests, which start it,
 * and the API there goes to it instead of GitHub (GITHUB_URL, GITHUB_API_URL).
 *
 * Who is signed in to "GitHub" is a cookie of this server, `fake_user=<id>.<login>`, so that every
 * test can be someone of its own, and `fake_deny=1` has them say no when they are asked. Tests set
 * things up under /_fake:
 *
 * - `POST /_fake/install?user=<id>.<login>` installs the App on that account (selected
 *   repositories), and says its number; `…/uninstall` takes it off.
 * - `POST /_fake/repo?user=<id>.<login>&name=<name>` makes an empty repository there that the
 *   installation covers, and says its number. `public=1`, `archived=1` and `readOnly=1` make it
 *   that; a body `{ "<path>": "<text>" }` gives it a first commit with those files.
 * - `POST /_fake/commit?user=<id>.<login>&repo=<number>` with `{ "<path>": "<text>" | null }`
 *   changes files on its default branch as that person, as an edit on GitHub, and says the commit.
 * - `POST /_fake/unselect?repo=<number>` takes the repository out of what the installation covers,
 *   as people do on GitHub; `…/select` puts it back. `POST /_fake/archived?repo=<number>&archived=1`
 *   archives it, which makes it read-only (`archived=0` takes that back).
 * - `POST /_fake/deliveries?repo=<number>&secret=<secret>` takes out the webhook deliveries about
 *   that repository so far, signed with the secret: `[{ headers, body }]`, for posting to the API.
 *   Also those of its installation that say it was taken out or put back.
 * - `GET /_fake/key` is the App's private key, for an API that saves projects to this GitHub.
 * - `GET /_fake/files?repo=<number>` is what its default branch has, path by path.
 * - `GET /_fake/lfs?repo=<number>` is what its large file storage has: the size of each object,
 *   by oid, and whether the content is that of the oid.
 * - `POST /_fake/app?deleted=1` deletes the App, as people can on GitHub: its own key is not
 *   taken any more (`deleted=0` takes that back).
 * - `POST /_fake/clock?ahead=<seconds>` sets the clock of this GitHub that far ahead of the
 *   computer's (behind, below 0), as its `Date` says and its check of the App's JWTs takes it.
 * - `POST /_fake/callback?url=<address>` changes the callback URL and the setup URL of the App,
 *   as people do in its settings on GitHub.
 * - `POST /_fake/account?user=<id>.<login>&type=Organization` makes an account GitHub has, as
 *   `GET /users/{login}` answers (`type` "User" unless said). People who signed in or installed
 *   the App are accounts already.
 * - `POST /_fake/fail?call=<pattern>&status=<status>` answers the next call of the API whose
 *   "METHOD /path" matches the pattern (a regular expression) with that status, once.
 * - `GET /_fake/state` says what it has, with the `prompt` of each authorizing.
 * - `GET /_fake/pack?repo=<number>` is a pack of everything its default branch reaches, for a real
 *   Git to read (`git index-pack`), with the commit of the branch in `x-fake-tip`.
 * - `POST /_fake/faults?<name>=<number>` sets those of its `faults` that are numbers, as
 *   `lfsDelayMs`, and those that are yes or no (`1` for yes), as `lfsQuota`; `GET /_fake/calls` is every call of the API, of Git and of Git LFS so far.
 */

const port = Number(process.env["PORT"] ?? "8400");
const fake = new FakeGitHub({
  callbackUrl: process.env["CALLBACK_URL"] ?? "https://editor.example.com/api/auth/github/callback",
});

const userOf = (text: string | null | undefined) => {
  const match = /^(\d+)\.([A-Za-z0-9-]+)$/.exec(text ?? "");
  return match ? { id: Number(match[1]), login: match[2]! } : undefined;
};

const cookieUser = (header: string | undefined) =>
  userOf(/(?:^|;\s*)fake_user=([^;]+)/.exec(header ?? "")?.[1]);

const server = createServer(async (incoming, outgoing) => {
  try {
    // By the name it was asked by, as what it answers names its own addresses.
    const url = new URL(
      incoming.url ?? "/",
      `http://${incoming.headers.host ?? `127.0.0.1:${port}`}`,
    );
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);

    let response: Response;
    if (url.pathname.startsWith("/_fake/")) {
      const user = userOf(url.searchParams.get("user"));
      switch (url.pathname) {
        case "/_fake/install":
          response = user
            ? Response.json({ installation: fake.install(user) })
            : new Response(null, { status: 400 });
          break;
        case "/_fake/repo": {
          const name = url.searchParams.get("name");
          if (!user || !name) {
            response = new Response(null, { status: 400 });
            break;
          }
          const files = body.length > 0 ? (JSON.parse(body.toString("utf8")) as object) : {};
          const repo = fake.addRepo(user, {
            name,
            select: true,
            private: url.searchParams.get("public") !== "1",
            files: files as Record<string, string>,
          });
          repo.archived = url.searchParams.get("archived") === "1";
          repo.readOnly = url.searchParams.get("readOnly") === "1";
          response = Response.json({ id: repo.id });
          break;
        }
        case "/_fake/commit": {
          const repo = Number(url.searchParams.get("repo"));
          if (!user || !fake.repos.has(repo)) {
            response = new Response(null, { status: 400 });
            break;
          }
          const files = JSON.parse(body.toString("utf8")) as Record<string, string | null>;
          response = Response.json({ sha: fake.commitAs(repo, user, files) });
          break;
        }
        case "/_fake/deliveries": {
          const repo = Number(url.searchParams.get("repo"));
          const secret = url.searchParams.get("secret") ?? "";
          const listed = (value: unknown) =>
            Array.isArray(value) && value.some((each) => (each as { id?: unknown }).id === repo);
          const about = (delivery: FakeDelivery) =>
            (delivery.payload["repository"] as { id?: unknown } | undefined)?.id === repo ||
            listed(delivery.payload["repositories_removed"]) ||
            listed(delivery.payload["repositories_added"]);
          const taken = fake.deliveries.filter(about);
          fake.deliveries.splice(
            0,
            fake.deliveries.length,
            ...fake.deliveries.filter((each) => !about(each)),
          );
          response = Response.json(taken.map((delivery) => FakeGitHub.signed(delivery, secret)));
          break;
        }
        case "/_fake/app":
          fake.appDeleted = url.searchParams.get("deleted") === "1";
          response = new Response(null, { status: 204 });
          break;
        case "/_fake/clock":
          fake.clockOffsetMs = Number(url.searchParams.get("ahead") ?? "0") * 1000 || 0;
          response = new Response(null, { status: 204 });
          break;
        case "/_fake/callback": {
          const address = url.searchParams.get("url");
          if (!address) {
            response = new Response(null, { status: 400 });
            break;
          }
          fake.callbackUrl = address;
          if (fake.setupUrl !== undefined) fake.setupUrl = address;
          response = new Response(null, { status: 204 });
          break;
        }
        case "/_fake/key":
          response = new Response(fake.privateKey);
          break;
        case "/_fake/files": {
          const repo = Number(url.searchParams.get("repo"));
          response = fake.repos.has(repo)
            ? Response.json(Object.fromEntries(fake.files(repo)))
            : new Response(null, { status: 404 });
          break;
        }
        case "/_fake/lfs": {
          const repo = fake.repos.get(Number(url.searchParams.get("repo")));
          response = repo
            ? Response.json(
                Object.fromEntries(
                  [...repo.lfs].map(([oid, data]) => [
                    oid,
                    {
                      size: data.length,
                      same: createHash("sha256").update(data).digest("hex") === oid,
                    },
                  ]),
                ),
              )
            : new Response(null, { status: 404 });
          break;
        }
        case "/_fake/unselect":
        case "/_fake/select": {
          const repo = Number(url.searchParams.get("repo"));
          if (!fake.repos.has(repo)) {
            response = new Response(null, { status: 404 });
            break;
          }
          if (url.pathname === "/_fake/select") fake.select(repo);
          else fake.unselect(repo);
          response = new Response(null, { status: 204 });
          break;
        }
        case "/_fake/archived": {
          const repo = Number(url.searchParams.get("repo"));
          if (!fake.repos.has(repo)) {
            response = new Response(null, { status: 404 });
            break;
          }
          fake.setArchived(repo, url.searchParams.get("archived") === "1");
          response = new Response(null, { status: 204 });
          break;
        }
        case "/_fake/uninstall":
          if (user) fake.uninstall(user);
          response = new Response(null, { status: user ? 204 : 400 });
          break;
        case "/_fake/account": {
          const type = url.searchParams.get("type") === "Organization" ? "Organization" : "User";
          if (user) fake.accounts.set(user.login.toLowerCase(), { ...user, type });
          response = new Response(null, { status: user ? 204 : 400 });
          break;
        }
        case "/_fake/fail": {
          const call = url.searchParams.get("call");
          const status = Number(url.searchParams.get("status") ?? "500");
          if (call) fake.faults.once.push({ match: new RegExp(call), status });
          response = new Response(null, { status: call ? 204 : 400 });
          break;
        }
        case "/_fake/pack": {
          const repo = fake.repos.get(Number(url.searchParams.get("repo")));
          const tip = repo?.refs.get(repo.defaultBranch);
          if (!repo || !tip) {
            response = new Response(null, { status: 404 });
            break;
          }
          const shas: string[] = [];
          const seen = new Set<string>();
          const walk = [tip];
          while (walk.length > 0) {
            const sha = walk.pop()!;
            if (seen.has(sha)) continue;
            seen.add(sha);
            const object = repo.objects.get(sha);
            if (!object) throw new Error(`the repository lacks ${sha}`);
            shas.push(sha);
            if (object.type === "commit") {
              const commit = repo.objects.readCommit(sha);
              walk.push(commit.tree, ...commit.parents);
            } else if (object.type === "tree")
              for (const item of repo.objects.readTree(sha))
                if (item.mode !== "160000") walk.push(item.sha);
          }
          const pieces: Buffer[] = [];
          for await (const piece of writePack(shas, async (sha) => repo.objects.get(sha)!))
            pieces.push(piece);
          response = new Response(Buffer.concat(pieces), { headers: { "x-fake-tip": tip } });
          break;
        }
        case "/_fake/faults": {
          const faults = fake.faults as unknown as Record<string, unknown>;
          for (const [key, value] of url.searchParams)
            if (typeof faults[key] === "number") faults[key] = Number(value);
            else if (typeof faults[key] === "boolean") faults[key] = value === "1";
          response = new Response(null, { status: 204 });
          break;
        }
        case "/_fake/calls":
          response = Response.json(fake.calls);
          break;
        case "/_fake/state":
          response = Response.json({
            installed: [...fake.installed.keys()],
            refreshes: fake.refreshes,
            prompts: fake.prompts,
          });
          break;
        default:
          response = new Response("no such thing", { status: 404 });
      }
    } else {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers))
        if (typeof value === "string") headers.set(name, value);
      response = await fake.handle(
        new Request(url, {
          method: incoming.method ?? "GET",
          headers,
          ...(body.length > 0 && { body }),
        }),
        // The browser's GitHub session: whoever the cookie says.
        cookieUser(incoming.headers.cookie),
        /(?:^|;\s*)fake_deny=1(?:;|$)/.test(incoming.headers.cookie ?? ""),
      );
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    outgoing.writeHead(500);
    outgoing.end(String(error));
  }
});

// Only this computer unless said (HOST): a test of containers has it on their network.
const host = process.env["HOST"] ?? "127.0.0.1";
server.listen(port, host, () => {
  console.log(`fake GitHub on http://${host}:${port}`);
});
