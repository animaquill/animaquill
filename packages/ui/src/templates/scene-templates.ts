import { fontsBefore, type BringFonts, type ClipState } from "@animaquill/core";
import { newId, type SceneManifest } from "@animaquill/schema";
import { sceneOfTemplate, templateOf, type SceneTemplate } from "@animaquill/scene-kit";
import type { TFunction } from "i18next";
import { commandFailedText } from "../i18n/failures.ts";
import type { FieldFocus } from "../properties/field-focus.ts";
import type { PropertySections } from "../properties/collapsed.ts";
import type { DropPlace, MediaAdded, NewScene, TimelineEditor } from "../timeline/editor.ts";
import { frameAt } from "../timeline/frames.ts";
import { blankScene } from "../timeline/scene-template.ts";
import { runWithFonts } from "../text/with-fonts.ts";
import type { Dialogs } from "../workbench/dialogs.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { LayoutController } from "../workbench/layout.ts";
import type { Notifications } from "../workbench/notifications.ts";
import type { ProjectSession } from "../workbench/session.ts";
import { filesOfScene, isChanged, restyled, type Kept } from "./restyle.ts";
import { BLANK, SCENE_TEMPLATES, templateOfClip } from "./templates.ts";

/** What the panel to pick a template was opened for. */
export interface PickerRequest {
  /** Where the scene goes. Without it, at the playhead. */
  readonly place?: DropPlace | undefined;
  /** The clip that gets another look, instead of a new scene. */
  readonly restyles?: string | undefined;
}

export interface PickerSnapshot {
  readonly request: PickerRequest | undefined;
  /** One of them is on its way to the timeline, which the panel must not cover. */
  readonly dragging: boolean;
}

const CLOSED: PickerSnapshot = { request: undefined, dragging: false };

/** A moment where everything of a new blank scene is in, in seconds. */
const BLANK_COVER = 1.2;

interface SceneTemplatesOptions {
  readonly session: ProjectSession;
  readonly timeline: TimelineEditor;
  readonly layout: Pick<LayoutController, "openPanel">;
  readonly sections: Pick<PropertySections, "set">;
  readonly fields: FieldFocus;
  readonly dialogs: Pick<Dialogs, "confirm">;
  readonly notifications: Pick<Notifications, "push">;
  /** Templates use fonts of the editor, which come into the project with them. */
  readonly bringFonts: BringFonts;
  readonly t: TFunction;
}

/**
 * New scenes from templates: the panel to pick one from, which every "new scene" opens, putting
 * one on the timeline, and giving a clip the look of another one. No DOM.
 */
export class SceneTemplates {
  readonly #with: SceneTemplatesOptions;
  readonly #emitter = new Emitter();
  /** What looks that clips had before took and the look they have now does not, by the clip. */
  readonly #kept = new Map<string, Kept>();
  #snapshot = CLOSED;

  constructor(options: SceneTemplatesOptions) {
    this.#with = options;
    let store = options.session.store;
    options.session.subscribe(() => {
      if (options.session.store === store) return;
      store = options.session.store;
      this.#kept.clear();
      this.close();
    });
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): PickerSnapshot => this.#snapshot;

  open(request: PickerRequest = {}): void {
    if (!this.#with.timeline.model) return;
    this.#set({ request, dragging: false });
    // What is picked is there at once then. If it cannot come, picking says so.
    const [first] = SCENE_TEMPLATES;
    if (first) sceneOfTemplate(first).catch(() => {});
  }

  close(): void {
    this.#set(CLOSED);
  }

  dragStarted(): void {
    this.#set({ ...this.#snapshot, dragging: true });
  }

  /** Dropped where nothing took it, the panel is back. */
  dragEnded(dropped: boolean): void {
    if (this.#snapshot.request)
      this.#set(dropped ? CLOSED : { ...this.#snapshot, dragging: false });
  }

  #set(next: PickerSnapshot): void {
    if (next === this.#snapshot) return;
    this.#snapshot = next;
    this.#emitter.emit();
  }

  /** People chose one in the panel. */
  async pick(id: string): Promise<void> {
    const { request } = this.#snapshot;
    this.close();
    if (request?.restyles !== undefined) await this.restyle(request.restyles, id);
    else await this.addAndType(id, request?.place);
  }

  /**
   * One was dropped on the timeline. From the panel people go on to its words; from the assets tab
   * they go on looking around there.
   */
  async drop(id: string, place: DropPlace): Promise<void> {
    const { request } = this.#snapshot;
    this.close();
    await (request ? this.addAndType(id, place) : this.add(id, place));
  }

  /**
   * Puts a scene of a template on the timeline: at a place, or at the playhead. Where a scene that
   * fills the picture is there already, one more that does goes after it: people make one after
   * another. What shows what is under it goes over that.
   */
  async add(id: string, place?: DropPlace): Promise<MediaAdded | undefined> {
    const { session, timeline, notifications, bringFonts, t } = this.#with;
    const { store } = session;
    const scene = await this.#sceneOf(id);
    if (!scene || !store || session.store !== store) return undefined;
    const { manifest, files } = scene;
    const use = { type: "scene.add", params: { id: newId("scene"), manifest, files } };
    const fonts = await fontsBefore(store, [use], bringFonts);
    // Where it goes is looked at after that: people can have moved on.
    if (session.store !== store) return undefined;
    if (!fonts.ok) {
      notifications.push(commandFailedText(t, fonts.error));
      return undefined;
    }
    const after = place || scene.over ? undefined : this.#sceneAtPlayhead();
    const made = { ...scene, before: fonts.calls };
    return timeline.addNewScene(made, place ?? (after === undefined ? undefined : { after }));
  }

  /** The same, and people type its first words right away, with all of it in the picture. */
  async addAndType(id: string, place?: DropPlace): Promise<void> {
    const { timeline, layout, sections, fields, session } = this.#with;
    const added = await this.add(id, place);
    const [clip] = added?.clips ?? [];
    const { model } = timeline;
    const box = clip === undefined ? undefined : model?.boxes.get(clip);
    if (!added || !model || !box) return;
    const moment = Math.min(templateOf(id)?.cover ?? BLANK_COVER, box.end - box.start);
    const last = frameAt(box.end, model.rate) - 1;
    timeline.seek(Math.max(Math.min(added.frame + frameAt(moment, model.rate), last), added.frame));
    sections.set("scene", ["object:params"], false);
    layout.openPanel("properties");
    const first = this.#manifestOf(session.store?.getState(), box.clip)?.params?.find(
      ({ type }) => type === "text",
    );
    if (first) fields.ask({ clip: box.id, path: `param.${first.id}` });
  }

  /** Gives a clip another look. What people put in stays, see `restyled`. */
  async restyle(clip: string, id: string): Promise<void> {
    const { session, timeline, dialogs, notifications, bringFonts, t } = this.#with;
    const { store } = session;
    const to = templateOf(id);
    const start = this.#restylable(clip);
    if (!store || !to || !start) return;
    const [next, original] = await Promise.all([this.#sceneOf(id), this.#sceneOf(start.from.id)]);
    if (!next || !original) return;
    // People and AI can have changed it while the files came in.
    const found = this.#restylable(clip);
    if (session.store !== store || !found) return;
    if (isChanged(filesOfScene(store.getState(), found.scene), original.files)) {
      const agreed = await dialogs.confirm({
        title: t("scenePicker.changed.title"),
        message: t("scenePicker.changed.message"),
        confirm: t("scenePicker.changed.confirm"),
      });
      if (!agreed || session.store !== store) return;
    } else if (found.from === to) return;
    const now = this.#restylable(clip);
    const { model } = timeline;
    if (!now || !model) return;
    const change = restyled({
      state: store.getState(),
      timeline: model.id,
      clip,
      from: now.from,
      to,
      files: next.files,
      kept: this.#kept.get(clip),
    });
    if (!change) return;
    const run = runWithFonts(bringFonts, (open) => session.store === open);
    const result = await run(store, change.calls);
    if (!result) return;
    if (result.ok) this.#kept.set(clip, change.kept);
    else notifications.push(commandFailedText(t, result.error));
  }

  #restylable(clip: string): { readonly from: SceneTemplate; readonly scene: string } | undefined {
    const { session, timeline } = this.#with;
    const source = timeline.model?.boxes.get(clip)?.clip.source;
    const from = templateOfClip(session.store?.getState(), source);
    return from && source && "scene" in source ? { from, scene: String(source.scene) } : undefined;
  }

  /** What makes the scene, with a name nothing else in the project has. */
  async #sceneOf(id: string): Promise<NewScene | undefined> {
    const { t, session, notifications } = this.#with;
    const scenes = Object.values(session.store?.getState().scenes ?? {});
    if (id === BLANK) {
      const name = t("scene.newName", { number: scenes.length + 1 });
      return blankScene(name, {
        param: t("scene.blank.param"),
        title: t("scene.blank.title"),
      });
    }
    const template = templateOf(id);
    if (!template) return undefined;
    const made = await sceneOfTemplate(template).catch((error: unknown) => {
      console.warn("The files of the templates could not be loaded", error);
      return undefined;
    });
    if (!made?.ok) {
      notifications.push(t("scenePicker.failed"));
      return undefined;
    }
    const names = new Set(scenes.map(({ name }) => name));
    let name = template.name;
    for (let count = 2; names.has(name); count += 1) name = `${template.name} ${count}`;
    return {
      manifest: { ...(made.manifest as SceneManifest), name },
      files: made.files,
      duration: template.duration,
      ...(template.overlay && { over: true }),
    };
  }

  /** The clip of a scene that fills the picture at the playhead, on the highest track with one. */
  #sceneAtPlayhead(): string | undefined {
    const { timeline, session } = this.#with;
    const { model } = timeline;
    if (!model) return undefined;
    const state = session.store?.getState();
    for (const row of model.rows) {
      const box = row.clips.find(
        ({ start, end, clip }) =>
          clip.source.kind === "scene" &&
          frameAt(start, model.rate) <= timeline.frame &&
          timeline.frame < frameAt(end, model.rate) &&
          templateOfClip(state, clip.source)?.overlay !== true,
      );
      if (box) return box.id;
    }
    return undefined;
  }

  #manifestOf(
    state: ReturnType<NonNullable<ProjectSession["store"]>["getState"]> | undefined,
    { source }: ClipState,
  ): SceneManifest | undefined {
    return "scene" in source ? state?.scenes[String(source.scene)] : undefined;
  }
}
