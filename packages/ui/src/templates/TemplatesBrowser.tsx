import { lazy, Suspense, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { SceneTemplate } from "@animaquill/scene-kit";
import { useWorkbench } from "../app/context.ts";
import { addedText } from "../resources/added-text.ts";
import { TEMPLATE_RESOURCE } from "../resources/library-state.ts";
import { useNotice } from "../resources/notice.ts";
import {
  ResourceBrowser,
  type ChosenProps,
  type ResourceIconProps,
} from "../resources/ResourceBrowser.tsx";
import type { Resource } from "../resources/resources.ts";
import { startTemplateDrag } from "./template-drag.ts";
import { SCENE_TEMPLATES, groupName, groupsOf } from "./templates.ts";
import { useIsTall } from "./use-shape.ts";
import styles from "../panels/TransitionsPanel.module.css";

// The addresses of the pictures come with the first of them that shows.
const TemplatePicture = lazy(() => import("./TemplatePicture.tsx"));

const GROUPS = groupsOf(SCENE_TEMPLATES);

const templateResources = (t: TFunction): readonly Resource<SceneTemplate>[] =>
  SCENE_TEMPLATES.map((template) => ({
    id: `${TEMPLATE_RESOURCE}${template.id}`,
    source: { kind: "built-in" },
    type: template.group,
    name: template.name,
    tags: [],
    keywords: [template.id, groupName(t, template.group)],
    length: template.duration,
    data: template,
  }));

function TemplateIcon({ resource, playing }: ResourceIconProps<SceneTemplate>) {
  const tall = useIsTall();
  return (
    <Suspense>
      <TemplatePicture id={resource.data.id} tall={tall} playing={playing} />
    </Suspense>
  );
}

const always = () => undefined;

/**
 * The templates of scenes among what comes with the editor: dragged onto the timeline, or put at the
 * playhead with a click, which says where it went. People go on looking around here.
 */
export function TemplatesBrowser({ chosen }: { readonly chosen?: ChosenProps }) {
  const { sceneTemplates, timeline, resourceHabits: habits } = useWorkbench();
  const { t } = useTranslation();
  const resources = useMemo(() => templateResources(t), [t]);
  const [notice, say] = useNotice();

  const add = async ({ id, name, data }: Resource<SceneTemplate>) => {
    const added = await sceneTemplates.add(data.id);
    if (!added) {
      say(id, t("assetPanel.failed"), undefined, true);
      return;
    }
    habits.used(id);
    const where = addedText(t, added, timeline.model?.rate);
    say(id, `${name}${where}`, `✓ ${where}`);
  };

  return (
    <div className={styles.panel}>
      <ResourceBrowser<SceneTemplate>
        tab="templates"
        label={t("assetPanel.category.templates")}
        searchLabel={t("scenePicker.search")}
        resources={resources}
        types={GROUPS}
        defaultGrouping="type"
        typeName={(group) => groupName(t, group)}
        canFavorite
        unavailable={always}
        Icon={TemplateIcon}
        onActivate={(resource) => void add(resource)}
        notice={notice}
        onDragStart={({ data }, event) =>
          startTemplateDrag(event.dataTransfer, {
            kind: "template",
            id: data.id,
            makes: { name: data.name, duration: data.duration },
          })
        }
        onDragEnd={({ id }, dropped) => {
          timeline.showDrop(undefined);
          if (dropped) habits.used(id);
        }}
        {...chosen}
      />
    </div>
  );
}
