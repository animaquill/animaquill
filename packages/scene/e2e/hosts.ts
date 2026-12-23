import type { APIRequestContext, APIResponse, Route } from "@playwright/test";

/**
 * The sites of the test, as close to real ones as a test gets: every part has its own origin, and
 * `*.localhost` counts as secure, like the real sites on https.
 */
export const PORT = 5199;

const site = (name: string) => `http://${name}.localhost:${PORT}`;

export const EDITOR = site("editor");
export const COMPOSITOR = site("box");
export const SCENES = [
  site("scene-0"),
  site("scene-1"),
  site("scene-2"),
  site("scene-3"),
  site("scene-4"),
  site("scene-5"),
  site("scene-6"),
  site("scene-7"),
] as const;
/** What a scene must never reach. It logs everything it gets. */
export const OUTSIDE = site("outside");
export const HEALTH = `http://localhost:${PORT}/health`;
export const LEAKS = `http://localhost:${PORT}/leaks`;

/**
 * Where Node.js gets what is at this address, and the host it has to name. Browsers know where
 * `*.localhost` is by themselves; the system under Node.js may not, as in CI.
 */
function fromNode(address: string) {
  const { host, pathname, search } = new URL(address);
  return { url: `http://127.0.0.1:${PORT}${pathname}${search}`, headers: { host } };
}

/** What the server answers to a request of the page, for a test that changes it on the way. */
export function answerTo(route: Route): Promise<APIResponse> {
  const { url, headers } = fromNode(route.request().url());
  return route.fetch({ url, headers: { ...route.request().headers(), ...headers } });
}

/** What the server answers to whoever asks for this address, without a page. */
export function answerAt(request: APIRequestContext, address: string): Promise<APIResponse> {
  const { url, headers } = fromNode(address);
  return request.get(url, { headers });
}
