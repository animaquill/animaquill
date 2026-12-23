import type { TFunction } from "i18next";
import type { Notifications } from "../workbench/notifications.ts";
import type { VoiceMessages } from "./recorder.ts";
import { clockName, takeTime } from "./time.ts";

/** What recording says to people, in the language of the editor. */
export const voiceMessages = (t: TFunction, notifications: Notifications): VoiceMessages => ({
  trackName: () => t("voice.track"),
  fileName: (startedAt) => `${t("voice.file", { time: clockName(startedAt) })}.wav`,
  notify: (message, options) => notifications.push(message, options),
  dismiss: (id) => notifications.dismiss(id),
  found: (seconds) => t("voice.found", { time: takeTime(seconds) }),
  dropped: (seconds) => t("voice.dropped", { time: takeTime(seconds) }),
  notPlaced: (seconds) => t("voice.notPlaced", { time: takeTime(seconds) }),
  several: (count, seconds) => t("voice.several", { count, time: takeTime(seconds) }),
  noRoom: t("voice.noRoom"),
  unplugged: t("voice.unplugged"),
  putBack: t("voice.putBack"),
  putBackLatest: t("voice.putBackLatest"),
  throwAway: t("voice.throwAway"),
  throwAwayAll: t("voice.throwAwayAll"),
});
