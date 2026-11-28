/**
 * The ways back from GitHub on `http://127.0.0.1:<port>` of the backend of `npx animaquill`, and
 * the routes of the editor's site they lead to, see github.ts: on their own, with nothing to import,
 * for the server of the sites, which only sends them on.
 */
export const BACK_PATHS = {
  manifest: { at: "/aq-github/manifest", to: "/api/local/github/manifest/back" },
  callback: { at: "/aq-github/callback", to: "/api/auth/github/callback" },
} as const;
