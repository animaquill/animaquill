import type { SceneTemplate } from "@animaquill/scene-kit";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { Button } from "../parts/Button.tsx";
import styles from "./TemplateRow.module.css";
import { useIsTall } from "./use-shape.ts";

const TemplatePicture = lazy(() => import("./TemplatePicture.tsx"));

interface TemplateRowProps {
  readonly clip: string;
  readonly template: SceneTemplate;
  readonly readOnly: boolean;
}

/** Which template the scene of a clip is from, and the way to another look for it. */
export function TemplateRow({ clip, template, readOnly }: TemplateRowProps) {
  const { sceneTemplates } = useWorkbench();
  const { t } = useTranslation();
  const tall = useIsTall();
  return (
    <div className={styles.row}>
      <span className={styles.picture} data-tall={tall || undefined}>
        <Suspense>
          <TemplatePicture id={template.id} tall={tall} />
        </Suspense>
      </span>
      <span className={styles.name} title={template.name}>
        {template.name}
      </span>
      <Button
        size="small"
        disabled={readOnly}
        aria-haspopup="dialog"
        onClick={() => sceneTemplates.open({ restyles: clip })}
      >
        {t("scenePicker.restyle")}
      </Button>
    </div>
  );
}
