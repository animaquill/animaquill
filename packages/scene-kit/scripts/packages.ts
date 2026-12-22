import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

/** The folder of the package a file is from, or nothing for the code of this workspace. */
const packageOf = (file: string) =>
  /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file.replaceAll("\\", "/"))?.[1];

/**
 * These files, and one of each package that theirs depend on: the files of a package can have the
 * code of another in them already, as those of d3-array have internmap, and then nothing says so but
 * its dependencies. Whoever lists the licenses in a build goes by files.
 */
export function withDependencies(files: ReadonlySet<string>): readonly string[] {
  const packages = new Set([...files].flatMap((file) => packageOf(file) ?? []));
  for (const folder of packages) {
    const modules = folder.slice(0, folder.lastIndexOf("/node_modules/") + "/node_modules".length);
    const { dependencies = {} } = JSON.parse(
      readFileSync(join(folder, "package.json"), "utf8"),
    ) as { readonly dependencies?: Readonly<Record<string, string>> };
    for (const name of Object.keys(dependencies)) {
      const places = [join(folder, "node_modules", name), join(modules, name)];
      const found = places.find((place) => existsSync(join(place, "package.json")));
      if (!found) throw new Error(`${folder} needs ${name}, whose license is not to be found`);
      packages.add(realpathSync(found));
    }
  }
  return [...new Set([...files, ...[...packages].map((folder) => join(folder, "package.json"))])];
}
