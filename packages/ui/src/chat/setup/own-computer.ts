import type { GuideSystem } from "../../local-ai/guide.ts";

/** What starts the editor on people's own computer, from where every service can be reached. */
export const RUN_HERE = "npx animaquill";

/**
 * What lets this page talk to a program with models on this computer, for its shell: Ollama and LM
 * Studio answer no page of another site unless told to. Undefined for a program not known.
 *
 * - Ollama: the environment variable OLLAMA_ORIGINS, set the way its FAQ has it for each system
 *   (docs.ollama.com/faq). It is read as Ollama starts.
 * - LM Studio: `lms server start --cors` (lmstudio.ai/docs/cli/server-start).
 */
export function allowCommand(
  kind: string,
  system: GuideSystem,
  origin: string,
): string | undefined {
  if (kind === "lmstudio") return "lms server start --cors";
  if (kind !== "ollama") return undefined;
  switch (system) {
    case "windows":
      return `setx OLLAMA_ORIGINS "${origin}"`;
    case "mac":
      return `launchctl setenv OLLAMA_ORIGINS "${origin}"`;
    case "linux":
      return `OLLAMA_ORIGINS="${origin}" ollama serve`;
  }
}

/** Whether a name is one of this very computer. */
export const isThisComputer = (hostname: string): boolean =>
  /^(?:localhost|.*\.localhost|127\.[\d.]+|\[::1\])$/.test(hostname);

/**
 * Whether the browser will ask people before this page may talk to a program on this computer:
 * Chrome does, for a page of the web, not for one of this computer itself.
 */
export async function asksForThisComputer(): Promise<boolean> {
  if (isThisComputer(location.hostname)) return false;
  for (const name of ["loopback-network", "local-network-access", "local-network"]) {
    try {
      const status = await navigator.permissions.query({ name: name as PermissionName });
      return status.state === "prompt";
    } catch {
      // Not what this browser calls it.
    }
  }
  return false;
}
