import { createHost } from "@animaquill/host/browser";
import { mountEditor, type EditorOptions } from "./mount.tsx";

export type AppOptions = Omit<EditorOptions, "host">;

/**
 * Starts the editor as an app of its own in a page, with projects in this browser and on its
 * computer.
 */
export async function startApp(element: HTMLElement, options: AppOptions): Promise<void> {
  await mountEditor(element, { ...options, host: createHost() });
}
