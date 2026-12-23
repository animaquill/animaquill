import { cpSync, readFileSync } from "node:fs";

/**
 * Before the package is packed: where it does not depend on `@animaquill/fonts`, because npm does not
 * have that version of it (see .github/workflows/publish.yml), the fonts go into `dist/fonts`, where
 * `fontsFolder` finds them. Otherwise they stay a package of their own, which an update leaves alone.
 */
const { dependencies = {} } = JSON.parse(readFileSync("package.json", "utf8")) as {
  dependencies?: Record<string, string>;
};
if (!("@animaquill/fonts" in dependencies)) {
  cpSync("../fonts/files", "dist/fonts", { recursive: true });
  console.log("The fonts are in dist/fonts");
}
