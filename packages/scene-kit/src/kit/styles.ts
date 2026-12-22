import css from "./kit.css?inline";

const first = (element: Element) => void document.head.prepend(element);

const style = document.createElement("style");
style.textContent = css;
first(style);

/**
 * The look of the whole project: what `code/theme.css` says about the variables of the themes holds
 * in every scene, without any of them asking for it. The import map of the page has every file there
 * is, so this can tell whether there is one; asking for a file that is not there would be reported.
 */
const THEME = "aq:/code/theme.css";

function themeOfProject(): string | undefined {
  const map = document.querySelector('script[type="importmap"]')?.textContent;
  if (!map) return undefined;
  const { imports } = JSON.parse(map) as { imports?: Record<string, string> };
  return imports?.[THEME];
}

const theme = themeOfProject();
if (theme !== undefined) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = theme;
  const loaded = new Promise<void>((resolve) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => resolve(), { once: true });
  });
  // Before everything the scene says for itself. The styles above are in a layer and lose anyway.
  first(link);
  await loaded;
}
