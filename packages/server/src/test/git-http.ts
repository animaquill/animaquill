import { spawn, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Git itself, for tests of what talks to it: `git` in a folder, and a real Git server over smart
 * HTTP (`git http-backend` as a CGI behind Node's HTTP server) that takes pushes into the bare
 * repositories of one folder, with Basic credentials it only notes.
 */

export const hasGit = spawnSync("git", ["--version"]).status === 0;

export const git = (cwd: string, ...args: string[]): string => {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
      GIT_CONFIG_NOSYSTEM: "1",
      HOME: cwd,
    },
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
};

/** Runs git with bytes on its input. */
export const gitWith = (cwd: string, input: Uint8Array, ...args: string[]) =>
  spawnSync("git", args, { cwd, input, encoding: "utf8" });

export interface GitHttp {
  /** http://127.0.0.1:<port> */
  readonly url: string;
  /** Each request as it came: its address and its Authorization. */
  readonly requests: { readonly url: string; readonly authorization: string | undefined }[];
  close(): Promise<void>;
}

/** `git http-backend` over HTTP, for the bare repositories in `root`, see above. */
export const gitHttp = async (root: string): Promise<GitHttp> => {
  const requests: { url: string; authorization: string | undefined }[] = [];
  const server: Server = createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? "/", "http://127.0.0.1");
    requests.push({ url: incoming.url ?? "", authorization: incoming.headers.authorization });
    const cgi = spawn("git", ["http-backend"], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: "1",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: root,
        PATH_INFO: decodeURIComponent(url.pathname),
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: incoming.method ?? "GET",
        CONTENT_TYPE: incoming.headers["content-type"] ?? "",
        // Who pushes, which http-backend wants for receive-pack.
        REMOTE_USER: "test",
        REMOTE_ADDR: "127.0.0.1",
        GIT_HTTP_MAX_REQUEST_BUFFER: "100M",
      },
    });
    incoming.pipe(cgi.stdin);
    cgi.stdin.on("error", () => {});
    incoming.on("aborted", () => cgi.kill());
    const out: Buffer[] = [];
    cgi.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    cgi.on("close", () => {
      const all = Buffer.concat(out);
      const split = all.indexOf("\r\n\r\n");
      const head = all.subarray(0, split < 0 ? 0 : split).toString("latin1");
      const body = split < 0 ? all : all.subarray(split + 4);
      let status = 200;
      const headers: Record<string, string> = {};
      for (const line of head.split("\r\n")) {
        const colon = line.indexOf(":");
        if (colon < 0) continue;
        const name = line.slice(0, colon).trim();
        const value = line.slice(colon + 1).trim();
        if (name.toLowerCase() === "status") status = Number(value.split(" ")[0]);
        else headers[name] = value;
      }
      if (!outgoing.headersSent) {
        outgoing.writeHead(status, headers);
        outgoing.end(body);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
