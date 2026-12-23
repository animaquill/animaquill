import type { ToolCallEntry, ToolEntry } from "@animaquill/agent";
import type { ExportData } from "@animaquill/tools";
import { useSyncExternalStore } from "react";
import { useWorkbench } from "../app/context.ts";
import { ExportResultView } from "../export/ExportResultView.tsx";
import { IssueList } from "../export/IssueList.tsx";
import { ToolRow } from "./ToolRow.tsx";
import type { Names } from "./toolSummary.ts";
import styles from "./turn/turn.module.css";

export const exportOf = (result: ToolEntry | undefined): ExportData | undefined =>
  result?.data?.export as ExportData | undefined;

/**
 * A call that exported the video or looked it over: its line, and what came of it under it, as the
 * list of exports shows it, with what to look at one press away.
 */
export function ExportRow(props: {
  readonly call: ToolCallEntry;
  readonly result: ToolEntry | undefined;
  readonly running: number | undefined;
  readonly names: Names;
}) {
  const { videos } = useWorkbench();
  useSyncExternalStore(videos.queue.subscribe, videos.queue.getSnapshot);
  const report = exportOf(props.result)?.report;
  // While the file is known in this page it can be played; after a reload its facts are left.
  const result = report?.file && videos.queue.get(report.id)?.result;
  const issues = report?.file?.issues ?? report?.check?.issues ?? [];
  return (
    <>
      <ToolRow {...props} />
      {result ? (
        <div className={styles.exported}>
          <ExportResultView result={result} />
        </div>
      ) : (
        report &&
        issues.length > 0 && (
          <div className={styles.exported}>
            <IssueList issues={issues} timeline={report.timeline} />
          </div>
        )
      )}
    </>
  );
}
