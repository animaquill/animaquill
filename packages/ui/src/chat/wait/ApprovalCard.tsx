import type { ToolEntry } from "@animaquill/agent";
import { aiTask } from "@animaquill/core";
import { ShieldQuestion } from "lucide-react";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { rowsOf } from "../change-rows.ts";
import { ChangeRows } from "../ChangeRows.tsx";
import type { PendingApproval } from "../session.ts";
import { summaryOf } from "../summary.ts";
import { WaitCard } from "./WaitCard.tsx";
import styles from "./wait.module.css";
import { changesShape, formatOfChoice, rateOf } from "../../export/choice.ts";
import { drawOutput, sizeIn } from "../../export/preview-draw.ts";
import { EXPORTS_FOLDER } from "../../export/request.ts";
import { formatTimecode, frameAt } from "../../timeline/frames.ts";
import type { ApproveRequest, ExportAsked as ExportAskedOf } from "@animaquill/tools";

/**
 * The change a task waits to make while people want to be asked first ("AI 改项目前先问我"), the
 * last thing of its turn: each place as it would be once written, each row opening to before and
 * after as on the card of changes, and three answers: not allowed (Esc), all of this turn, allowed
 * (Enter). What people type meanwhile in the box of the chat does not allow it and goes to AI with
 * it (`ChatSession.declineWith`). The first change of the task that waits; the next one shows once
 * this one is answered.
 */
export function TaskApproval({ task }: { readonly task: string }) {
  const { chat } = useWorkbench();
  const { approvals } = useSyncExternalStore(chat.subscribe, chat.getSnapshot);
  const pending = approvals.find((each) => each.task === task);
  return pending ? <ApprovalCard key={pending.id} pending={pending} /> : null;
}

function ApprovalCard({ pending }: { readonly pending: PendingApproval }) {
  const { chat } = useWorkbench();
  const { t } = useTranslation();
  const { request, task, id } = pending;
  // As the card of the task will say it once written: from what the tool tells of the change.
  const summary = useMemo(() => {
    const told: ToolEntry = {
      role: "tool",
      call: id,
      name: request.tool,
      ok: true,
      text: "",
      at: 0,
      data: { changes: request.changes, ...(request.summary && { summary: request.summary }) },
    };
    return summaryOf([told]);
  }, [id, request]);
  const rows = useMemo(() => rowsOf(summary.changes), [summary]);
  const seen = useMemo(() => ({ before: request.before, after: request.after }), [request]);
  // Words written in the box meanwhile go as "not allowed": the card says so, and "允许" is no
  // longer the one button that stands out.
  const project = chat.projectKey;
  const chatId = chat.getSnapshot().id;
  const readDraft = useCallback(
    () => (project === undefined || chatId === undefined ? "" : chat.drafts.read(project, chatId)),
    [chat, project, chatId],
  );
  const typing = useSyncExternalStore(chat.drafts.subscribe, readDraft).trim() !== "";
  return (
    <WaitCard
      kind="approve"
      icon={<ShieldQuestion size={13} aria-hidden />}
      title={
        request.export
          ? t("chat.approve.exportTitle")
          : t("chat.approve.title", { count: rows.length })
      }
      testId="chat-approve"
      foot={
        typing ? (
          <p className={styles.footText} data-testid="chat-approve-typing">
            {t("chat.approve.typing")}
          </p>
        ) : undefined
      }
      actions={[
        {
          id: "chat-approve-no",
          label: t("chat.approve.no"),
          keys: "Escape",
          onAct: () => chat.answerApproval(id, "no"),
        },
        {
          id: "chat-approve-task",
          label: t("chat.approve.task"),
          onAct: () => chat.answerApproval(id, "task"),
        },
        {
          id: "chat-approve-once",
          label: t("chat.approve.once"),
          primary: !typing,
          keys: "Enter",
          onAct: () => chat.answerApproval(id, "once"),
        },
      ]}
    >
      {request.export ? (
        <ExportAsked request={{ ...request, export: request.export }} />
      ) : (
        <ChangeRows
          said={summary.said}
          rows={rows}
          seen={seen}
          origin={`${aiTask(task)}#ask#${id}`}
        />
      )}
    </WaitCard>
  );
}

/** The picture of the card is at most this large on the page, and drawn with twice the pixels. */
const PICTURE = { width: 132, height: 96 };
const SHARP = 2;

/** The video AI wants to export: what it looks like, what it is called and is, and where it goes. */
function ExportAsked({
  request,
}: {
  readonly request: ApproveRequest & { export: ExportAskedOf };
}) {
  const { timeline, videos } = useWorkbench();
  const { t } = useTranslation();
  const { before: state, export: asked } = request;
  const { name, width, height, fps, from, to, fit } = asked;
  const rate = timeline.model?.rate;
  const at = (seconds: number) => (rate ? formatTimecode(frameAt(seconds, rate), rate) : "");
  const inProject = videos.places()[0] === "project";
  const source = formatOfChoice(state.manifest.formats, asked);
  const cut = source && width / height < source.width / source.height ? "cropSides" : "cropEnds";
  const size = sizeIn(asked, PICTURE);
  const draw = useCallback(
    (canvas: HTMLCanvasElement) => {
      const gone = new AbortController();
      // From its middle, which says more of a video than how it starts.
      void videos
        .picture(state, asked.timeline, asked.format, (from + to) / 2, 480)
        .then((picture) => {
          if (picture && !gone.signal.aborted) {
            const drawn = { width: size.width * SHARP, height: size.height * SHARP };
            drawOutput(canvas, picture, drawn, fit);
            canvas.dataset["ready"] = "true";
          }
          picture?.close();
        });
      return () => gone.abort();
    },
    [videos, state, asked, from, to, fit, size.width, size.height],
  );
  return (
    <div className={styles.exported}>
      <canvas ref={draw} style={size} aria-hidden="true" data-testid="chat-approve-picture" />
      <div>
        <p className={styles.exportName}>{name}</p>
        <p>
          {[
            `${width}×${height}`,
            t("export.setup.fps", { fps: Math.round(rateOf(fps) * 100) / 100 }),
            `${at(from)} – ${at(to)}`,
          ].join(" · ")}
        </p>
        {source && changesShape(source, asked) && (
          <p className={styles.exportFit}>
            {t(`chat.approve.exportFit.${fit === "crop" ? cut : fit}`)}
          </p>
        )}
        <p>{inProject ? `${EXPORTS_FOLDER}/` : t("export.setup.place.download")}</p>
      </div>
    </div>
  );
}
