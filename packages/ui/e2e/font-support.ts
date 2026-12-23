import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A computer like this one with other fonts, by a configuration of its own. Without the cache of
 * this computer, which has the fonts by the names they really have.
 */
export function computerWith(rules: string): Record<string, string> {
  const folder = mkdtempSync(join(tmpdir(), "animaquill-fonts-"));
  const file = join(folder, "fonts.conf");
  writeFileSync(
    file,
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
      <fontconfig><dir>/usr/share/fonts</dir><cachedir>${folder}</cachedir>
      <include>/etc/fonts/conf.d</include>${rules}</fontconfig>`,
  );
  return { ...(process.env as Record<string, string>), FONTCONFIG_FILE: file };
}

/** Takes fonts away, by where their files are. */
const withoutFonts = (...files: readonly string[]) =>
  `<selectfont><rejectfont>${files.map((file) => `<glob>/usr/share/fonts/${file}</glob>`).join("")}</rejectfont></selectfont>`;

/** A font that says it is another one, as people have who installed something of that name. */
const calls = (family: string, name: string) =>
  `<match target="scan"><test name="family"><string>${family}</string></test>
    <edit name="family" mode="assign_replace"><string>${name}</string></edit></match>`;

/** Computers that differ in the fonts they have, by the rules for `computerWith`. */
export const COMPUTERS = {
  "as this one": undefined,
  "without Chinese fonts": withoutFonts(
    "*/wqy/*",
    "*/unifont/*",
    "*/ipafont-gothic/*",
    "*japanese*",
  ),
  "with other fonts of these names":
    calls("WenQuanYi Zen Hei", "得意黑") + calls("FreeSerif", "Noto Sans SC"),
} as const;
