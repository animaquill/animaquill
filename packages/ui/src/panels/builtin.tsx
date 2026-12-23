import {
  AudioLines,
  Blend,
  Captions,
  CodeXml,
  Diamond,
  Download,
  Files,
  Gauge,
  Images,
  MessagesSquare,
  MonitorPlay,
  Rows3,
  SlidersHorizontal,
  SlidersVertical,
  TriangleAlert,
  Type,
} from "lucide-react";
import { FadeIcon } from "./FadeIcon.tsx";
import { FxIcon } from "./FxIcon.tsx";
import { CaptionsPanel } from "../captions/CaptionsPanel.tsx";
import { ChatPanel } from "../chat/ChatPanel.tsx";
import { CodePanel } from "../code/CodePanel.tsx";
import { FilesPanel } from "../code/FilesPanel.tsx";
import { ProblemsPanel } from "../problems/ProblemsPanel.tsx";
import { TimelinePanel } from "../timeline/TimelinePanel.tsx";
import type { PanelDefinition, PanelSize } from "../workbench/panels.ts";
import { DiagnosticsPanel } from "../diagnostics/DiagnosticsPanel.tsx";
import { ExportsPanel } from "../export/ExportsPanel.tsx";
import { KeyframesPanel } from "../keyframes/KeyframesPanel.tsx";
import { PropertiesPanel } from "../properties/PropertiesPanel.tsx";
import { MixerPanel } from "../mixer/MixerPanel.tsx";
import { AssetsPanel } from "./AssetsPanel.tsx";
import { PreviewPanel } from "./PreviewPanel.tsx";
import { EffectsPanel, SoundEffectsPanel } from "./EffectsPanel.tsx";
import { FadesPanel, TransitionsPanel } from "./TransitionsPanel.tsx";
import { TextPanel } from "../text/TextPanel.tsx";

const LARGE: readonly PanelSize[] = ["large"];
const TALL: readonly PanelSize[] = ["tall"];
const WIDE: readonly PanelSize[] = ["wide"];

/** Lists to pick from, which belong together: none of them opens over the picture they are for. */
const LISTS = ["assets", "text", "transitions", "fades", "effects", "soundEffects", "files"];

export const builtinPanels: readonly PanelDefinition[] = [
  {
    type: "files",
    title: (t) => t("panel.files.title"),
    icon: Files,
    area: "left",
    sizes: TALL,
    component: FilesPanel,
    among: LISTS,
    keys: ["mod+shift+e"],
  },
  {
    type: "assets",
    title: (t) => t("panel.assets.title"),
    icon: Images,
    area: "left",
    sizes: ["tall", "large"],
    among: LISTS,
    component: AssetsPanel,
  },
  {
    type: "text",
    title: (t) => t("panel.text.title"),
    icon: Type,
    area: "left",
    sizes: ["tall", "large"],
    among: LISTS,
    component: TextPanel,
    beside: "assets",
  },
  {
    type: "transitions",
    title: (t) => t("panel.transitions.title"),
    icon: Blend,
    area: "left",
    sizes: ["tall", "large"],
    among: LISTS,
    component: TransitionsPanel,
  },
  {
    type: "fades",
    title: (t) => t("panel.fades.title"),
    icon: FadeIcon,
    area: "left",
    sizes: ["tall", "large"],
    among: LISTS,
    component: FadesPanel,
  },
  {
    type: "effects",
    title: (t) => t("panel.effects.title"),
    icon: FxIcon,
    area: "left",
    sizes: ["tall", "large"],
    among: LISTS,
    component: EffectsPanel,
  },
  {
    type: "soundEffects",
    title: (t) => t("panel.soundEffects.title"),
    icon: AudioLines,
    area: "left",
    sizes: ["tall", "large"],
    among: LISTS,
    component: SoundEffectsPanel,
  },
  {
    type: "preview",
    title: (t) => t("panel.preview.title"),
    icon: MonitorPlay,
    area: "center",
    sizes: LARGE,
    component: PreviewPanel,
    keepAlive: true,
  },
  {
    type: "code",
    title: (t) => t("panel.code.title"),
    icon: CodeXml,
    area: "center",
    sizes: LARGE,
    component: CodePanel,
    keepAlive: true,
    beside: "preview",
  },
  {
    type: "properties",
    title: (t) => t("panel.properties.title"),
    icon: SlidersHorizontal,
    area: "right",
    sizes: TALL,
    component: PropertiesPanel,
  },
  {
    type: "mixer",
    title: (t) => t("panel.mixer.title"),
    icon: SlidersVertical,
    area: "right",
    sizes: TALL,
    component: MixerPanel,
  },
  {
    type: "chat",
    title: (t) => t("panel.chat.title"),
    icon: MessagesSquare,
    area: "right",
    sizes: TALL,
    component: ChatPanel,
    keepAlive: true,
    alone: { minWidth: 340, narrowMinWidth: 300 },
  },
  {
    type: "timeline",
    title: (t) => t("panel.timeline.title"),
    icon: Rows3,
    area: "bottom",
    sizes: WIDE,
    component: TimelinePanel,
  },
  {
    type: "keyframes",
    title: (t) => t("panel.keyframes.title"),
    icon: Diamond,
    area: "bottom",
    sizes: WIDE,
    component: KeyframesPanel,
  },
  {
    type: "captions",
    title: (t) => t("panel.captions.title"),
    icon: Captions,
    area: "bottom",
    sizes: ["wide", "tall"],
    component: CaptionsPanel,
    uncovers: "timeline",
    beside: "keyframes",
  },
  {
    type: "problems",
    title: (t) => t("panel.problems.title"),
    icon: TriangleAlert,
    area: "bottom",
    sizes: ["wide", "tall"],
    component: ProblemsPanel,
    keys: ["mod+shift+m"],
  },
  {
    type: "exports",
    title: (t) => t("panel.exports.title"),
    icon: Download,
    area: "bottom",
    sizes: ["wide", "tall"],
    component: ExportsPanel,
  },
  {
    type: "performance",
    title: (t) => t("panel.performance.title"),
    icon: Gauge,
    area: "bottom",
    sizes: WIDE,
    component: DiagnosticsPanel,
  },
];
