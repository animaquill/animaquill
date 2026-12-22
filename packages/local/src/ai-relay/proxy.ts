/**
 * The proxy that people's environment names for https, as `curl` reads it: Node does not go by it
 * on its own. Only `HTTPS_PROXY` and `NO_PROXY`, in either case, and only HTTP proxies.
 */

export interface Proxy {
  readonly hostname: string;
  readonly port: number;
  /** The connection to the proxy itself is TLS. */
  readonly tls: boolean;
  /** What `Proxy-Authorization` says, where the address has a name and password. */
  readonly authorization?: string;
  /** Its address as it can be shown: without the name and password. */
  readonly name: string;
}

type Environment = Readonly<Record<string, string | undefined>>;

const valueOf = (env: Environment, name: string) =>
  (env[name.toLowerCase()] ?? env[name])?.trim() || undefined;

/** The proxy of `HTTPS_PROXY`, undefined without one. Throws, in Chinese, on one it cannot use. */
export function proxyFrom(env: Environment): Proxy | undefined {
  const given = valueOf(env, "HTTPS_PROXY");
  if (given === undefined) return undefined;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? given : `http://${given}`);
  } catch {
    throw new Error("HTTPS_PROXY 里的地址读不懂，要写成 http://127.0.0.1:7890 这样");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(
      `HTTPS_PROXY 只能用 HTTP 代理，不能用 ${url.protocol.slice(0, -1)}：代理软件一般也有一个 HTTP 端口，写成 http://127.0.0.1:7890 这样`,
    );
  }
  const tls = url.protocol === "https:";
  const port = url.port === "" ? (tls ? 443 : 80) : Number(url.port);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  return {
    hostname,
    port,
    tls,
    ...(credentials !== ":" && {
      authorization: `Basic ${Buffer.from(credentials, "utf8").toString("base64")}`,
    }),
    name: `${url.hostname}:${port}`,
  };
}

/** Whether `NO_PROXY` keeps a name off the proxy: the name, one it is under, or `*`. */
export function skipsProxy(env: Environment, hostname: string): boolean {
  return (valueOf(env, "NO_PROXY") ?? "")
    .split(/[\s,]+/)
    .map((entry) => entry.toLowerCase().replace(/^\*?\./, ""))
    .some((entry) => entry === "*" || (entry !== "" && `.${hostname}`.endsWith(`.${entry}`)));
}
