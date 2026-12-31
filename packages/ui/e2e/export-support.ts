import type { Page } from "@playwright/test";

/**
 * Keeps an export that runs in this page from getting past a frame, however fast this machine
 * encodes, as a computer that stopped would: the compositor gets no request for that frame or any
 * after it. A fast machine is done with a project of 40 seconds in two, before a test that asks how
 * far it is gets to know. Its window, where it has one, sends from a page of its own. Ends with the
 * page, or with `letGo`. Goes by projects of 30 frames a second.
 */
export const holdAt = (page: Page, frame: number) =>
  page.evaluate(
    (seconds) => {
      const waiting: (() => void)[] = [];
      let isHeld = true;
      Object.assign(window, {
        letGo: () => {
          isHeld = false;
          for (const sendNow of waiting.splice(0)) sendNow();
        },
      });
      const hold = (realm: typeof globalThis) => {
        const { prototype } = realm.MessagePort;
        const send = prototype.postMessage;
        prototype.postMessage = function (this: MessagePort, message: unknown, ...rest: never[]) {
          const asked = message as { type?: unknown; seconds?: unknown } | null;
          const isPast =
            asked?.type === "encode-frame" &&
            typeof asked.seconds === "number" &&
            asked.seconds >= seconds;
          if (isHeld && isPast) waiting.push(() => send.call(this, message, ...rest));
          else send.call(this, message, ...rest);
        };
      };
      hold(window);
      const windows = (
        window as unknown as {
          documentPictureInPicture?: { requestWindow(options: unknown): Promise<Window> };
        }
      ).documentPictureInPicture;
      if (!windows) return;
      const request = windows.requestWindow.bind(windows);
      windows.requestWindow = async (options) => {
        const opened = await request(options);
        hold(opened as unknown as typeof globalThis);
        return opened;
      };
    },
    frame / 30 - 1e-6,
  );

/** Lets an export go on that `holdAt` stopped. */
export const letGo = (page: Page) =>
  page.evaluate(() => (window as unknown as { letGo(): void }).letGo());
