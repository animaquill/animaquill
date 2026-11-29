import { localSites, sitesOfPage, startEditor } from "@animaquill/web";
import { serverOnline, signInLocally } from "@animaquill/web/online";

// The page of the editor on this computer, from the server of this package. Where the backend of
// this computer runs with it (the page says so, see `backendMeta` of server.ts), the online mode
// is there too: the person who started it, without signing in, see `signInLocally`; or, for a
// team (`--listen`), those on its list, who sign in through GitHub. Without it, as
// with `--offline`, only the offline mode. Reports stay here, where people can save or copy them.
const root = document.querySelector<HTMLElement>("#root");
if (root) {
  const backend = document
    .querySelector('meta[name="animaquill-backend"]')
    ?.getAttribute("content");
  // The sites the server says, as it learns them only as it starts (a team's server is given
  // them); else this computer's, at whatever port it was started with.
  const sites = sitesOfPage(document) ?? localSites(Number(location.port || 80));
  const version = import.meta.env["VITE_VERSION"] ?? "local";
  const signedIn = backend === "local" ? await signInLocally() : undefined;
  await startEditor({
    root,
    sites,
    version,
    ...(signedIn && {
      online: serverOnline({
        editor: sites.editor,
        version,
        local: { binding: signedIn.kind === "bound" ? signedIn.key : undefined },
      }),
    }),
    // For a team (`--listen`): people sign in through GitHub, those on its list.
    ...(backend === "listen" && {
      online: serverOnline({ editor: sites.editor, version, listen: true }),
    }),
  });
}
