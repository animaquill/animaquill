/** The longest a key can be. */
const KEY_LENGTH = 8192;
/** What is secret of one service at most, as JSON. */
const SECRET_BYTES = 64 * 1024;

/** Headers people send a service or a model, by their names. */
export type SecretHeaders = Readonly<Record<string, string>>;

/**
 * What is secret of a service people set up, kept apart from its settings: its key, its address and
 * the headers that go with it, and the same of each of its models that has its own, by the id of
 * the model. All of it is kept as one.
 */
export interface ServiceSecret {
  readonly key?: string;
  readonly baseUrl?: string;
  readonly headers?: SecretHeaders;
  readonly models?: Readonly<
    Record<string, { readonly baseUrl?: string; readonly headers?: SecretHeaders }>
  >;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Names of query parameters that carry a secret, such as `?key=` or `?api_key=`. */
const SECRET_PARAM = /key|token|secret|passw|auth|signature|^sig$|credential/i;

/**
 * Whether an address of a service carries a secret: a user or password (`user:pass@`), or a
 * parameter of the query named like one. Keys go as keys, never in the address.
 */
export function urlHasSecret(text: string): boolean {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return false;
  }
  if (url.username !== "" || url.password !== "") return true;
  return [...url.searchParams.keys()].some((name) => SECRET_PARAM.test(name));
}

const isText = (value: unknown, max = 2000): value is string =>
  typeof value === "string" && value.length <= max;

/** The size of a value as JSON, in bytes as UTF-8. */
const jsonBytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value) ?? "").length;

/** Headers as a secret has them: up to 64, names of up to 200 characters, values of up to 8000. */
function readSecretHeaders(value: unknown): SecretHeaders | undefined | false {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 64) return false;
  for (const [name, each] of entries)
    if (name === "" || name.length > 200 || !isText(each, 8000)) return false;
  return entries.length > 0 ? (value as SecretHeaders) : undefined;
}

/**
 * What is secret of a service as it can be kept, see `ServiceSecret`, or undefined where anything of
 * it is not as it should be, or it is larger than `SECRET_BYTES`. Whatever else it has is left
 * out. What an address or a header is like is the editor's to check, as it is of the settings: here
 * only that each is a text.
 */
export function readServiceSecret(value: unknown): ServiceSecret | undefined {
  if (!isRecord(value)) return undefined;
  const { key, baseUrl, headers, models } = value;
  if (key !== undefined && (typeof key !== "string" || key === "" || key.length > KEY_LENGTH))
    return undefined;
  if (baseUrl !== undefined && !isText(baseUrl)) return undefined;
  const ownHeaders = readSecretHeaders(headers);
  if (ownHeaders === false) return undefined;
  let own: Record<string, { baseUrl?: string; headers?: SecretHeaders }> | undefined;
  if (models !== undefined) {
    if (!isRecord(models) || Object.keys(models).length > 1000) return undefined;
    own = {};
    for (const [id, model] of Object.entries(models)) {
      if (id === "" || id.length > 300 || !isRecord(model)) return undefined;
      if (model.baseUrl !== undefined && !isText(model.baseUrl)) return undefined;
      const modelHeaders = readSecretHeaders(model.headers);
      if (modelHeaders === false) return undefined;
      if (model.baseUrl === undefined && modelHeaders === undefined) continue;
      own[id] = {
        ...(model.baseUrl !== undefined && { baseUrl: model.baseUrl as string }),
        ...(modelHeaders && { headers: modelHeaders }),
      };
    }
  }
  const secret: ServiceSecret = {
    ...(key !== undefined && { key }),
    ...(baseUrl !== undefined && { baseUrl: baseUrl as string }),
    ...(ownHeaders && { headers: ownHeaders }),
    ...(own && Object.keys(own).length > 0 && { models: own }),
  };
  return jsonBytes(secret) > SECRET_BYTES ? undefined : secret;
}
