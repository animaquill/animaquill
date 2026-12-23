import type { TFunction } from "i18next";
import { commandFailedText } from "../i18n/failures.ts";
import type { Notifications } from "../workbench/notifications.ts";
import type { CaptionMessages } from "./editor.ts";

const plain = { interpolation: { escapeValue: false } } as const;

/** What the list of captions says to people, in the language of the editor. */
export const captionMessages = (t: TFunction, notifications: Notifications): CaptionMessages => ({
  commandFailed: (failure) => notifications.push(commandFailedText(t, failure)),
  changedMeanwhile: (other, useOther) =>
    notifications.push(t("captions.changedMeanwhile", { text: other, ...plain }), {
      actions: [{ label: t("captions.useOther"), run: useOther }],
    }),
  removedMeanwhile: (text, putBack) =>
    notifications.push(t("captions.removedMeanwhile", { text, ...plain }), {
      stays: true,
      actions: [{ label: t("captions.putBack"), run: putBack }],
    }),
});
