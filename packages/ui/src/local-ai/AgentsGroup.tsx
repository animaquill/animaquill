import {
  INSTRUCTIONS_FILE,
  type ProjectStore,
  MAX_PROJECT_NOTES,
  projectNotes,
} from "@animaquill/core";
import { useTranslation } from "react-i18next";
import { useProject, useWorkbench } from "../app/context.ts";
import { Group, Row, CommitText } from "../project/parts.tsx";
import settings from "../settings/Settings.module.css";
import project from "../project/Project.module.css";
import styles from "./AgentsGroup.module.css";

/** Whether the project has its instructions for AI. */
export const hasInstructions = (files: Readonly<Record<string, unknown>> | undefined): boolean =>
  files !== undefined && Object.hasOwn(files, INSTRUCTIONS_FILE);

/**
 * 给 AI 的说明: what people and AI wrote down of how this project looks and is made, which AI reads
 * in every conversation (`projectNotes` of its AGENTS.md), written right here. The rest of the file,
 * which says how such projects work, is in the code tab. A project that has no such file gets one
 * only once there is something to say in it: its folder is people's.
 */
export function AgentsGroup({
  store,
  locked,
}: {
  readonly store: ProjectStore;
  readonly locked: boolean;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const state = useProject(store);
  if (!state) return null;
  const notes = projectNotes(state.files[INSTRUCTIONS_FILE]);
  const over = [...notes].length > MAX_PROJECT_NOTES;
  return (
    <Group title={t("projectProps.groups.agents")}>
      <Row
        id="agents"
        name={t("localAi.agents.notes")}
        help={t("localAi.agents.notesHelp")}
        wide
        below={
          <>
            <CommitText
              label={t("localAi.agents.notes")}
              value={notes}
              multiline
              disabled={locked}
              className={`${project.wideText} ${styles.notes}`}
              placeholder={t("localAi.agents.placeholder")}
              onCommit={(text) => workbench.setProjectNotes(text)}
            />
            <span className={styles.foot}>
              {over && (
                <span className={styles.over} data-testid="project-notes-over">
                  {t("localAi.agents.over", { count: MAX_PROJECT_NOTES })}
                </span>
              )}
              {hasInstructions(state.files) && (
                <button
                  type="button"
                  className={settings.link}
                  title={t("localAi.agents.openHelp")}
                  onClick={() => workbench.openInstructions()}
                >
                  {t("localAi.agents.open")}
                </button>
              )}
            </span>
          </>
        }
      />
    </Group>
  );
}
