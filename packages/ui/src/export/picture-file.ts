import type { FileKind, FolderAccess, LocalFolder } from "@animaquill/host";

/**
 * A picture, or what else goes with a video, as a file: in a folder of people where there is one, else in the downloads, so that it
 * is never lost to a folder that is closed by now. Resolves to where it is, as people read it.
 */
export async function savePicture(
  {
    folders,
    folder,
    path,
  }: {
    readonly folders: Pick<FolderAccess, "fileIn" | "saveFile">;
    readonly folder: LocalFolder | undefined;
    /** The folders in that one, down to where it goes. */
    readonly path: readonly string[];
  },
  picture: Blob,
  name: string,
  kind: FileKind,
): Promise<string> {
  if (folder && folders.fileIn) {
    try {
      if ((await folder.requestAccess()) !== "granted") throw new Error("The folder is closed");
      const file = await folders.fileIn(folder, path, name, kind);
      await file.write(new Uint8Array(await picture.arrayBuffer()), 0);
      await file.finish();
      return [...path, file.name].join("/");
    } catch (error) {
      console.warn("It is a download instead", error);
    }
  }
  folders.saveFile(picture, name);
  return name;
}
