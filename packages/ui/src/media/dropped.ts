import { looksLikeMedia } from "@animaquill/media";
import type { FailedFile } from "./import-report.ts";
import type { FilesToImport } from "./library.ts";

/** What of a drop or a paste can be read here, which is over once the event is. */
type Dropped = Pick<DataTransfer, "files" | "items">;

const readEntries = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));

/** Every file in a folder that was dropped, also those in the folders in it. */
async function* filesUnder(folder: FileSystemDirectoryEntry): AsyncGenerator<File> {
  const reader = folder.createReader();
  // The browser gives them in parts, and an empty one is the end.
  for (let part = await readEntries(reader); part.length > 0; part = await readEntries(reader)) {
    for (const entry of part.toSorted((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
      if (entry.isDirectory) yield* filesUnder(entry as FileSystemDirectoryEntry);
      else if (looksLikeMedia(entry.name)) {
        yield await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject),
        );
      }
    }
  }
}

/**
 * The files of a drop, those in folders among them too. For a project that this browser keeps; a
 * project folder has its own way, see `ProjectFolders.droppedFiles`. Call it in the event.
 */
export function droppedFiles({ files, items }: Dropped): Promise<FilesToImport> {
  const loose = [...files];
  const folders = Array.from(items, (item) => item.webkitGetAsEntry?.()).filter(
    (entry): entry is FileSystemDirectoryEntry => entry?.isDirectory === true,
  );
  const names = new Set(folders.map(({ name }) => name));
  // A folder is in the list of files as well, as a file that cannot be read.
  const own = loose.filter(({ name }) => !names.has(name));
  return (async () => {
    const inFolders: File[] = [];
    const failed: FailedFile[] = [];
    for (const folder of folders) {
      const before = inFolders.length;
      try {
        for await (const file of filesUnder(folder)) inFolders.push(file);
        if (inFolders.length === before)
          failed.push({ name: folder.name, problem: { reason: "empty-folder" } });
      } catch (error) {
        console.warn("A folder that people dropped cannot be read", error);
        failed.push({ name: folder.name, problem: { reason: "not-read" } });
      }
    }
    return { files: [...own, ...inFolders], failed };
  })();
}

/** The address of a picture dragged from a page, where the browser gave no file for it. */
export function pictureOnPage(
  transfer: Pick<DataTransfer, "files" | "getData">,
): string | undefined {
  if (transfer.files.length > 0) return undefined;
  const html = transfer.getData("text/html");
  const inPage = html
    ? new DOMParser().parseFromString(html, "text/html").querySelector("img")?.src
    : undefined;
  const address =
    inPage ??
    transfer
      .getData("text/uri-list")
      .split(/\r?\n/)
      .find((line) => line !== "" && !line.startsWith("#"));
  return address !== undefined && /^(https?:|data:image\/)/.test(address) ? address : undefined;
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
};

/** What a picture from a page is called: as its address says, with an extension that it has. */
export function pictureName(address: string, type: string, fallback: string): string {
  const extension = EXTENSIONS[type] ?? type.replace(/^image\//, "");
  if (address.startsWith("data:")) return `${fallback}.${extension}`;
  let last = "";
  try {
    last = decodeURIComponent(new URL(address).pathname.split("/").at(-1) ?? "");
  } catch {
    // No name to be had.
  }
  const stem = last.replace(/\.[A-Za-z0-9]{1,8}$/, "").trim() || fallback;
  return `${stem}.${extension}`;
}

/** Gets a picture from the page it is on, or says that the page does not let others have it. */
export async function pictureFrom(address: string, fallback: string): Promise<FilesToImport> {
  try {
    const answer = await fetch(address, { credentials: "omit", referrerPolicy: "no-referrer" });
    const picture = await answer.blob();
    if (answer.ok && picture.type.startsWith("image/")) {
      const name = pictureName(address, picture.type, fallback);
      return { files: [new File([picture], name, { type: picture.type })] };
    }
  } catch (error) {
    console.warn("A picture on a page could not be had", error);
  }
  const name = address.startsWith("data:")
    ? fallback
    : pictureName(address, "", fallback).replace(/\.$/, "");
  return { failed: [{ name, problem: { reason: "not-fetched" } }] };
}
