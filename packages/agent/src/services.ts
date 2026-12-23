import { parseListedModels, type ListedModel } from "./model-discovery.ts";
import { withoutKeys } from "./secrets.ts";
import { plainFetch, WEB_PAGE_SAID } from "./requests.ts";

/**
 * AI services people bring themselves: which kinds there are, how each is reached, and what people
 * set up. Keys are not part of this, see `KeyStore` of the host.
 */

/** How a service is talked to. These are the ones the browser agent supports. */
export type Protocol =
  | "anthropic-messages"
  | "openai-responses"
  | "openai-completions"
  | "google-generative-ai"
  | "mistral-conversations";

export const PROTOCOLS: readonly Protocol[] = [
  "anthropic-messages",
  "openai-responses",
  "openai-completions",
  "google-generative-ai",
  "mistral-conversations",
];

export interface ServiceKind {
  readonly id: string;
  /** What the service calls itself. Names of products are not translated. */
  readonly name: string;
  readonly protocol: Protocol;
  /** Where it is, which people can change. Empty for services people point at themselves. */
  readonly baseUrl: string;
  /** What the library knows about the models of this service, by its name there. */
  readonly catalog?: string;
  /** The page of the service where people make a key. */
  readonly keyUrl?: string;
  /**
   * It does not let a web page read its answers (no CORS), so that it only works through the relay
   * of `npx animaquill`. All of this about pages was looked at on 2026-12-22, with the requests as
   * they are sent (`plainFetch`).
   */
  readonly blocksBrowsers?: true;
  /**
   * A page can read what it answers, but not that it refused the key: that looks the same as no
   * connection at all.
   */
  readonly hidesRefusal?: true;
  /** It is outside China like those of the group "abroad", and out of reach from most of it. */
  readonly abroad?: true;
  /**
   * Its list of models does not say whether the key is right: "open" gives it to anyone, "closed"
   * lets no page read it. The key is tried with a word from a model instead.
   */
  readonly list?: "open" | "closed";
  /** People give the address, as for a server of their own. */
  readonly custom?: true;
  /** A program on people's own computer, at the address it always has: it needs no key. */
  readonly local?: true;
  /** Where adding a service lists it. */
  readonly group: ServiceGroup;
  /**
   * The models a new service of this kind starts with, best first, the first one the default:
   * models that see pictures and call tools, a strong one and a cheaper one. Looked up in the
   * documents of every service on 2026-12-22. A name with `*` at its end is the newest of those
   * that begin so, for services that put a date into it.
   */
  readonly recommended?: readonly string[];
  /** Models of these that surely are there, for a service whose list cannot be read. */
  readonly tried?: readonly string[];
}

/** How adding a service groups the kinds, in the order they show. */
export type ServiceGroup = "common" | "china" | "abroad" | "local" | "own";
export const SERVICE_GROUPS: readonly ServiceGroup[] = [
  "common",
  "china",
  "abroad",
  "local",
  "own",
];

/**
 * The kinds of services, in the order adding one lists them. Change this table when a service
 * changes: nothing else depends on it.
 */
export const SERVICE_KINDS: readonly ServiceKind[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    protocol: "openai-completions",
    baseUrl: "https://api.deepseek.com",
    keyUrl: "https://platform.deepseek.com/api_keys",
    catalog: "deepseek",
    group: "common",
    recommended: ["deepseek-flash", "deepseek-v4-pro"],
  },
  {
    id: "dashscope",
    name: "通义千问",
    protocol: "openai-completions",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    keyUrl: "https://bailian.console.aliyun.com/?tab=model#/api-key",
    group: "common",
    recommended: ["qwen4-max", "qwen3.7-plus", "qwen3.8-flash"],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    protocol: "anthropic-messages",
    baseUrl: "https://api.anthropic.com",
    keyUrl: "https://platform.claude.com/settings/keys",
    catalog: "anthropic",
    abroad: true,
    group: "common",
    recommended: ["claude-sonnet-5-6", "claude-opus-5-6"],
  },
  {
    id: "openai",
    name: "OpenAI",
    protocol: "openai-responses",
    baseUrl: "https://api.openai.com/v1",
    keyUrl: "https://platform.openai.com/api-keys",
    catalog: "openai",
    abroad: true,
    hidesRefusal: true,
    group: "common",
    recommended: ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-6.1-terra"],
  },
  {
    id: "google",
    name: "Google Gemini",
    protocol: "google-generative-ai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    keyUrl: "https://aistudio.google.com/apikey",
    catalog: "google",
    abroad: true,
    group: "common",
    recommended: ["gemini-4-neon", "gemini-4-carbon", "gemini-helium"],
  },
  {
    id: "moonshot",
    name: "Kimi",
    protocol: "openai-completions",
    baseUrl: "https://api.moonshot.cn/v1",
    keyUrl: "https://platform.kimi.com/console/api-keys",
    catalog: "moonshotai-cn",
    group: "china",
    recommended: ["kimi-k3.1-pro", "kimi-k3"],
  },
  {
    id: "volcengine",
    name: "豆包（火山方舟）",
    protocol: "openai-completions",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    keyUrl: "https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey",
    hidesRefusal: true,
    list: "closed",
    group: "china",
    recommended: ["doubao-seed-2-1-pro-*", "doubao-seed-2-2-turbo-*"],
    tried: ["doubao-seed-2-1-pro-260915", "doubao-seed-2-2-turbo-261215"],
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    protocol: "openai-completions",
    baseUrl: "https://api.siliconflow.cn/v1",
    keyUrl: "https://cloud.siliconflow.cn/account/ak",
    group: "china",
    recommended: ["deepseek-ai/DeepSeek-V4.1-Flash", "zai-org/GLM-5.3-Flash", "Qwen/Qwen3.8-27B"],
  },
  {
    id: "qianfan",
    name: "百度千帆",
    protocol: "openai-completions",
    baseUrl: "https://qianfan.baidubce.com/v2",
    keyUrl: "https://console.bce.baidu.com/iam/#/iam/apikey/list",
    group: "china",
    recommended: ["deepseek-v4.1-flash", "glm-5.4"],
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    protocol: "openai-completions",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    keyUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
    blocksBrowsers: true,
    group: "china",
    recommended: ["glm-5.4", "glm-5.3-flash"],
  },
  {
    id: "minimax",
    name: "MiniMax",
    protocol: "anthropic-messages",
    baseUrl: "https://api.minimaxi.com/anthropic",
    keyUrl: "https://platform.minimax.cn/user-center/basic-information/interface-key",
    catalog: "minimax-cn",
    blocksBrowsers: true,
    group: "china",
    recommended: ["MiniMax-M4", "MiniMax-M3.1-Flash"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    protocol: "openai-completions",
    baseUrl: "https://openrouter.ai/api/v1",
    keyUrl: "https://openrouter.ai/settings/keys",
    catalog: "openrouter",
    list: "open",
    group: "abroad",
    recommended: [
      "~openai/gpt-sol-latest",
      "~google/gemini-pro-latest",
      "~deepseek/deepseek-flash-latest",
    ],
  },
  {
    id: "xai",
    name: "xAI",
    protocol: "openai-responses",
    baseUrl: "https://api.x.ai/v1",
    keyUrl: "https://console.x.ai",
    catalog: "xai",
    group: "abroad",
    recommended: ["grok-4.7"],
  },
  {
    id: "zai",
    name: "Z.ai",
    protocol: "openai-completions",
    baseUrl: "https://api.z.ai/api/paas/v4",
    keyUrl: "https://z.ai/manage-apikey/apikey-list",
    catalog: "zai",
    blocksBrowsers: true,
    group: "abroad",
    recommended: ["glm-5.4", "glm-5.3-flash"],
  },
  {
    id: "groq",
    name: "Groq",
    protocol: "openai-completions",
    baseUrl: "https://api.groq.com/openai/v1",
    keyUrl: "https://console.groq.com/keys",
    catalog: "groq",
    group: "abroad",
    recommended: ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"],
  },
  {
    id: "mistral",
    name: "Mistral",
    protocol: "mistral-conversations",
    baseUrl: "https://api.mistral.ai",
    keyUrl: "https://console.mistral.ai/api-keys",
    catalog: "mistral",
    group: "abroad",
    recommended: ["mistral-large-latest", "mistral-medium-latest"],
  },
  {
    id: "together",
    name: "Together",
    protocol: "openai-completions",
    baseUrl: "https://api.together.ai/v1",
    keyUrl: "https://api.together.ai/settings/api-keys",
    catalog: "together",
    group: "abroad",
    recommended: ["moonshotai/Kimi-K3.1-Pro", "deepseek-ai/DeepSeek-V4.1-Flash"],
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    protocol: "openai-completions",
    baseUrl: "https://router.huggingface.co/v1",
    keyUrl: "https://huggingface.co/settings/tokens",
    catalog: "huggingface",
    list: "open",
    group: "abroad",
    recommended: ["moonshotai/Kimi-K3.1-Pro", "deepseek-ai/DeepSeek-V4.1-Flash"],
  },
  {
    id: "cerebras",
    name: "Cerebras",
    protocol: "openai-completions",
    baseUrl: "https://api.cerebras.ai/v1",
    keyUrl: "https://cloud.cerebras.ai",
    catalog: "cerebras",
    hidesRefusal: true,
    group: "abroad",
    recommended: ["qwen-3.8-27b", "gpt-oss-120b"],
  },
  {
    id: "fireworks",
    name: "Fireworks",
    protocol: "openai-completions",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    keyUrl: "https://app.fireworks.ai/settings/users/api-keys",
    catalog: "fireworks",
    group: "abroad",
    recommended: [
      "accounts/fireworks/models/kimi-k3p1-pro",
      "accounts/fireworks/models/glm-5p3-flash",
    ],
  },
  {
    id: "nvidia",
    name: "NVIDIA",
    protocol: "openai-completions",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    keyUrl: "https://build.nvidia.com/settings/api-keys",
    catalog: "nvidia",
    blocksBrowsers: true,
    list: "open",
    group: "abroad",
    recommended: ["moonshotai/kimi-k3.1-pro", "z-ai/glm-5.3-flash"],
  },
  {
    id: "ollama",
    name: "Ollama",
    protocol: "openai-completions",
    baseUrl: "http://localhost:11434/v1",
    local: true,
    group: "local",
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    protocol: "openai-completions",
    baseUrl: "http://localhost:1234/v1",
    local: true,
    group: "local",
  },
  {
    id: "openai-compatible",
    name: "OpenAI 兼容",
    protocol: "openai-completions",
    baseUrl: "",
    custom: true,
    group: "own",
  },
  {
    id: "anthropic-compatible",
    name: "Anthropic 兼容",
    protocol: "anthropic-messages",
    baseUrl: "",
    custom: true,
    group: "own",
  },
];

/**
 * The names of the services above, which the relay of `npx animaquill` goes to by itself. To any
 * other it goes only where the page says that people gave that address (`relayFetch` of the host).
 */
export const BUILT_IN_HOSTS: ReadonlySet<string> = new Set(
  SERVICE_KINDS.flatMap(({ baseUrl, local }) =>
    baseUrl === "" || local ? [] : [new URL(baseUrl).hostname],
  ),
);

export const kindOf = (id: string): ServiceKind | undefined =>
  SERVICE_KINDS.find((kind) => kind.id === id);

/** Whether a service of a kind is of no use without a key: servers of one's own may need none. */
export const needsKey = (kind: string): boolean => {
  const found = kindOf(kind);
  return found !== undefined && !found.custom && !found.local;
};

/** Only https, and plain http for this computer and the local network, where servers of one's own are. */
export function checkBaseUrl(text: string): string | undefined {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.username || url.password || url.search || url.hash) return undefined;
  return url.href.replace(/\/+$/, "");
}

/** Names and addresses of this computer and of the network around it. */
const NEARBY =
  /^(?:localhost|.+\.(?:localhost|local|lan)|(?:127|10)\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+|\[(?:::1|f[cde][\da-f:]+)\])$/;

/**
 * The address people mean by what they typed, as `checkBaseUrl` has it: without the https:// in
 * front it is put there, or http:// for this computer and the local network. Undefined for what is
 * no address.
 */
export function completeBaseUrl(text: string): string | undefined {
  const typed = text.trim();
  if (/^https?:/i.test(typed)) return checkBaseUrl(typed);
  if (typed.startsWith("/") || typed.includes("://")) return undefined;
  const secure = checkBaseUrl(`https://${typed}`);
  if (secure === undefined) return undefined;
  const { hostname, port } = new URL(secure);
  // One word is the name of a computer nearby where a port follows, and otherwise no address yet.
  const oneWord = !/[.:]/.test(hostname);
  if (oneWord && hostname !== "localhost" && port === "") return undefined;
  return oneWord || NEARBY.test(hostname) ? checkBaseUrl(`http://${typed}`) : secure;
}

/**
 * Why talking to a service did not work, in a few kinds that call for different advice:
 * "contextFull" is a conversation too long for its model, which the conversation tells once making
 * room did not help (`Conversation`); the words of services say it too. "quota" is an account with
 * nothing left, which some services answer as 403 as if the key were wrong: it is told first.
 * "cut" is an answer that broke off on its way: the service was there.
 * "notApi" is an address that answers, but not as an AI service does.
 */
export type FailureKind =
  | "network"
  | "cut"
  | "quota"
  | "key"
  | "rate"
  | "notFound"
  | "notApi"
  | "server"
  | "contextFull"
  | "other";

export interface ServiceFailure {
  readonly kind: FailureKind;
  /** What the service or the browser said, without keys. */
  readonly message: string;
}

/** How a request that nobody answered in time says so, see `listModels` and `askModel`. */
const TIMED_OUT = /^(?:TimeoutError\b|timeout after\b)/;

/**
 * How an answer says that it broke off on its way: Chrome, Firefox and Safari where the connection
 * went, and pi where the answer ended without its last word.
 */
const BROKEN_OFF =
  /^(?:TypeError: )?(?:network error|terminated|Error in (?:input|body) stream|The network connection was lost\.?)$|\bended (?:before|without)\b|\bstream disconnected\b|premature (?:close|end)/i;

/** Whether a failure is an answer that broke off on its way: asked again, it most often comes. */
export const brokeOff = (message: string): boolean => BROKEN_OFF.test(message.trim());

/** Whether a failure is that no answer came in time. */
export const timedOut = (failure: ServiceFailure): boolean => TIMED_OUT.test(failure.message);

const FAILURES: readonly [FailureKind, RegExp][] = [
  ["notApi", new RegExp(`${WEB_PAGE_SAID}|^not JSON\\b`)],
  ["network", TIMED_OUT],
  ["cut", BROKEN_OFF],
  [
    "contextFull",
    /prompt (?:is )?too long|request_too_large|exceeds the context window|maximum context length|context[_ ]length[_ ]exceeded|context window exceeded|input token count.*exceeds the maximum|reduce the length of the messages|too large for model with \d+ maximum context/i,
  ],
  [
    "network",
    /failed to fetch|networkerror|load failed|connection error|fetch failed|err_[a-z_]+|\bcors\b|net::/i,
  ],
  // So many a minute is no account with nothing left, though Google calls it a quota too.
  ["rate", /per[ _-]?(?:minute|second)|\b[rt]pm\b/i],
  [
    "quota",
    /\b402\b|quota|insufficient[ _]?(?:account[ _])?(?:balance|funds|credit)|balance (?:is )?(?:insufficient|too low|not enough)|credit balance|billing|arrears|overdue|payment required|余额|额度|欠费/iu,
  ],
  [
    "key",
    /\b40[13]\b|api[ _-]?key|unauthori[sz]ed|authenticat|permission denied|invalid[_ ]?(?:x-)?api|incorrect api/i,
  ],
  ["rate", /\b429\b|rate[ _-]?limit|too many requests/i],
  ["notFound", /\b404\b|not[ _]found|does not exist|no such model|unknown model/i],
  ["server", /\b5\d\d\b|overloaded|internal server error|bad gateway|unavailable/i],
];

const REFUSES_PICTURES =
  /unknown variant [`'"]?image|\bimage(?:_url|[_ ]inputs?|[_ ]urls?|[_ ]content|s)?[`'"]? (?:is |are )?(?:currently )?(?:not supported|unsupported|not enabled|not allowed|only supported by)|(?:not|n't) (?:currently )?support(?:ing)?\b[^.]{0,20}\b(?:images?|vision|multimodal)|no endpoints[^.]{0,40}\bimage|unsupported[^.]{0,20}\bimage_url|at most 0 image|not a (?:multimodal|vision) model|missing data required for image input|content must be a string/i;
/** What a sentence about one picture, or about making pictures, says besides. */
const ONE_PICTURE =
  /\b(?:formats?|media[ _-]?types?|mime|animat\w*|gif|svg|webp|avif|heic|heif|tiff?|bmp|larger|bigger|sizes?|exceed\w*|dimensions?|resolutions?|corrupt\w*|generat\w*|outputs?|edit(?:s|ing)?)\b/i;

/**
 * Whether a service refused a request because the model takes no pictures, in the words of the
 * services: DeepSeek, Mistral, Groq, OpenRouter, llama.cpp, vLLM, Ollama, OpenAI. Not where one
 * picture was too large, broken or of a kind it does not read, which says nothing of the model.
 */
export const refusesPictures = (message: string): boolean =>
  message
    .split(/(?<=[.!?])\s|\n/)
    .some((sentence) => REFUSES_PICTURES.test(sentence) && !ONE_PICTURE.test(sentence));

/** What kind of failure a message tells of. */
export function failureOf(
  message: string,
  keys: Iterable<string | undefined> = [],
): ServiceFailure {
  const clean = withoutKeys(message, keys).slice(0, 2000);
  const kind = FAILURES.find(([, pattern]) => pattern.test(clean))?.[0] ?? "other";
  return { kind, message: clean };
}

export type ModelList =
  | { readonly ok: true; readonly models: readonly ListedModel[] }
  | { readonly ok: false; readonly failure: ServiceFailure };

interface ListRequest {
  readonly url: string;
  readonly headers: Record<string, string>;
}

function listRequest(protocol: Protocol, baseUrl: string, key: string): ListRequest {
  const bearer: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
  switch (protocol) {
    case "anthropic-messages":
      return {
        url: `${baseUrl}/v1/models?limit=1000`,
        headers: {
          ...(key && { "x-api-key": key }),
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
      };
    case "google-generative-ai":
      return {
        url: `${baseUrl}/models?pageSize=1000`,
        headers: key ? { "x-goog-api-key": key } : {},
      };
    case "mistral-conversations":
      return { url: `${baseUrl}/v1/models`, headers: bearer };
    case "openai-responses":
    case "openai-completions":
      return { url: `${baseUrl}/models`, headers: bearer };
  }
}

/** How long a service may take to list its models. */
export const LIST_TIMEOUT_MS = 20_000;

/** Asks a service which models it has; one that does not answer in time is as one out of reach. */
export async function listModels(
  protocol: Protocol,
  baseUrl: string,
  key: string,
  options: {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    readonly fetch?: typeof fetch;
    /**
     * What goes with the request besides the key: the service's own headers (a key it wants in a
     * header of its own among them).
     */
    readonly headers?: Readonly<Record<string, string>>;
  } = {},
): Promise<ModelList> {
  const request = listRequest(protocol, baseUrl, key);
  const send = options.fetch ?? plainFetch;
  const late = AbortSignal.timeout(options.timeoutMs ?? LIST_TIMEOUT_MS);
  try {
    const response = await send(request.url, {
      headers: { ...request.headers, ...options.headers },
      signal: options.signal ? AbortSignal.any([options.signal, late]) : late,
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { ok: false, failure: failureOf(`${response.status} ${body.slice(0, 500)}`, [key]) };
    }
    const body = await response.text();
    let said: unknown;
    try {
      said = JSON.parse(body);
    } catch {
      return { ok: false, failure: failureOf(`not JSON: ${body.slice(0, 200)}`, [key]) };
    }
    return { ok: true, models: parseListedModels(said) };
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return { ok: false, failure: failureOf(message, [key]) };
  }
}

/**
 * The models a new service starts with, the default first: those of its kind's `recommended` that
 * the service has. A program on people's own computer starts with all it has, as people put each
 * one there. None where nothing recommended is there: people pick then.
 */
export function recommendedOf(kind: ServiceKind, models: readonly ListedModel[]): string[] {
  const ids = models.filter((model) => model.chat !== false).map((model) => model.id);
  if (kind.local) return ids;
  return [
    ...new Set(
      (kind.recommended ?? []).flatMap((name) => {
        if (!name.endsWith("*")) return ids.includes(name) ? [name] : [];
        const start = name.slice(0, -1);
        const newest = ids
          .filter((id) => id.startsWith(start) && /^\d+$/.test(id.slice(start.length)))
          .toSorted()
          .at(-1);
        return newest === undefined ? [] : [newest];
      }),
    ),
  ];
}
