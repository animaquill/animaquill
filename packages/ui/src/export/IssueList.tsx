import type { OutputIssue } from "@animaquill/core";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { formatTimecode, frameAt } from "../timeline/frames.ts";
import { issueText } from "./issue-text.ts";
import styles from "./IssueList.module.css";

/** What to look at in a video, each a press away from the moment it is at. */
export function IssueList({
  issues,
  timeline: id,
}: {
  readonly issues: readonly OutputIssue[];
  /** The timeline it is of: nothing goes there while another one is open. */
  readonly timeline: string;
}) {
  const { timeline } = useWorkbench();
  const { t } = useTranslation();
  const { model } = timeline;
  if (!model) return null;
  return (
    <ul className={styles.issues} aria-label={t("export.done.issues")}>
      {issues.map((issue) => {
        const at = formatTimecode(frameAt(issue.from, model.rate), model.rate);
        return (
          <li key={`${issue.kind}/${issue.from}/${issue.layer ?? ""}/${issue.text ?? ""}`}>
            <button
              type="button"
              disabled={model.id !== id}
              onClick={() => {
                timeline.goTo(frameAt(issue.from, model.rate));
                if (issue.layer !== undefined && model.boxes.has(issue.layer)) {
                  timeline.selectOnly(issue.layer);
                }
              }}
            >
              <TriangleAlert size={12} />
              <span className={styles.at}>{at}</span>
              <span className={styles.what}>{issueText(t, issue)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
