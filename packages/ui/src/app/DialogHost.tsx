import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../parts/Button.tsx";
import { Dialog } from "../parts/Dialog.tsx";
import { Progress } from "../parts/Progress.tsx";
import { Select } from "../parts/Select.tsx";
import { TextField } from "../parts/TextField.tsx";
import type {
  DialogChoice,
  DialogRequest,
  FormAnswer,
  ProgressRequest,
} from "../workbench/dialogs.ts";
import { BothChangedDialog } from "./BothChangedDialog.tsx";
import { useWorkbench } from "./context.ts";
import { NewProjectDialog } from "./NewProjectDialog.tsx";
import styles from "./DialogHost.module.css";
import { ExportDialog } from "../export/ExportDialog.tsx";

/** Something that takes a while. It stays until that is over; only Escape and its button stop it. */
function Waiting({ request }: { request: ProgressRequest }) {
  const { title, detail, ratio, amount, cancel, stopping, stopped, stop } = request;
  return (
    <Dialog
      title={title}
      onDismiss={stop}
      outside={false}
      foot={amount ?? ""}
      buttons={
        <Button disabled={stopped} onClick={stop}>
          {cancel}
        </Button>
      }
    >
      <p className={styles.detail}>{stopped ? stopping : (detail ?? "\u00A0")}</p>
      <Progress label={title} value={ratio} />
    </Dialog>
  );
}

type FormRequest = Extract<DialogRequest, { kind: "form" }>;
type QuestionRequest = Exclude<
  DialogRequest,
  | ProgressRequest
  | FormRequest
  | Extract<DialogRequest, { kind: "newProject" }>
  | Extract<DialogRequest, { kind: "bothChanged" }>
  | Extract<DialogRequest, { kind: "export" }>
>;

/** Choices before something starts. A list each, because there are few options and no typing. */
function Form({ request }: { request: FormRequest }) {
  const { dialogs } = useWorkbench();
  const { t } = useTranslation();
  const [values, setValues] = useState<FormAnswer>(() =>
    Object.fromEntries(request.fields.map(({ id, value }) => [id, value])),
  );
  const confirm = useRef<HTMLButtonElement>(null);

  const dismiss = () => dialogs.answer(undefined);
  const { title, fields, notes = [], notesFirst = false } = request;
  const noteList = notes.length > 0 && (
    <ul className={styles.notes}>
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
  return (
    <Dialog
      title={title}
      wide
      onDismiss={dismiss}
      focus={confirm}
      buttons={
        <>
          <Button onClick={dismiss}>{t("dialog.cancel")}</Button>
          <Button ref={confirm} kind="primary" onClick={() => dialogs.answer(values)}>
            {request.confirm}
          </Button>
        </>
      }
    >
      {notesFirst && noteList}
      <div className={styles.fields}>
        {fields.map(({ id, label, options }) => (
          <div key={id} className={styles.field}>
            <span aria-hidden="true">{label}</span>
            <Select
              label={label}
              value={values[id] ?? ""}
              options={options}
              onChange={(value) => setValues({ ...values, [id]: value })}
            />
          </div>
        ))}
      </div>
      {!notesFirst && noteList}
    </Dialog>
  );
}

/** A question, a name to type, or a choice of a few ways on. */
function Question({ request }: { request: QuestionRequest }) {
  const { dialogs } = useWorkbench();
  const { t } = useTranslation();
  const [value, setValue] = useState(request.kind === "prompt" ? (request.value ?? "") : "");
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const wanted = useRef<HTMLButtonElement>(null);

  const isPrompt = request.kind === "prompt";
  // Choices of a sentence each, one under another; cancelling stays apart, below them.
  const stacked = request.kind === "choice" && request.stacked === true;
  const isConfirm = request.kind === "confirm";
  const danger = isConfirm && request.danger === true;
  const details = isConfirm || request.kind === "choice" ? (request.details ?? []) : [];
  const notes = request.kind === "choice" ? (request.notes ?? []) : [];
  const pictures = request.kind === "choice" ? (request.pictures ?? []) : [];
  const canConfirm = !isPrompt || request.allowEmpty === true || value.trim().length > 0;
  const confirm = () => {
    if (canConfirm) dialogs.answer(isPrompt ? value.trim() : true);
  };
  const dismiss = () => {
    if (request.kind === "choice" && request.staysOpen) return;
    dialogs.answer(isConfirm ? false : undefined);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // During composition Enter belongs to the input method.
    if (event.key === "Enter" && isPrompt && !event.nativeEvent.isComposing) {
      event.preventDefault();
      confirm();
    }
  };

  const kindOf = (choice: DialogChoice) => choice.kind ?? "secondary";
  const canDismiss = request.kind !== "choice" || request.staysOpen !== true;
  const hasCancel =
    !(isConfirm && request.noticeOnly) && !(request.kind === "choice" && request.done);

  return (
    <Dialog
      title={request.title}
      wide={details.length > 0 || pictures.length > 0}
      onDismiss={canDismiss ? dismiss : undefined}
      // A dangerous action should not happen by pressing Enter once more.
      focus={
        isPrompt
          ? input
          : request.kind === "choice" && request.focus !== undefined
            ? wanted
            : cancel
      }
      onKeyDown={onKeyDown}
      buttons={
        <>
          {hasCancel && (
            <Button
              ref={cancel}
              kind={isConfirm && request.keep ? "primary" : "secondary"}
              onClick={dismiss}
            >
              {(!isPrompt && request.cancel) || t("dialog.cancel")}
            </Button>
          )}
          {stacked ? null : request.kind === "choice" ? (
            request.choices.map((choice) => (
              <Button
                key={choice.id}
                ref={request.focus === choice.id ? wanted : null}
                kind={kindOf(choice)}
                // With nothing to cancel, what people most likely want is where the keys are.
                // oxlint-disable-next-line jsx-a11y/no-autofocus
                autoFocus={
                  request.focus === undefined && request.done === true && choice.kind === "primary"
                }
                onClick={() => dialogs.answer(choice.id)}
              >
                {choice.label}
              </Button>
            ))
          ) : (
            <Button
              kind={danger ? "danger" : isConfirm && request.keep ? "secondary" : "primary"}
              disabled={!canConfirm}
              onClick={confirm}
            >
              {request.confirm}
            </Button>
          )}
        </>
      }
    >
      {!isPrompt && request.message !== "" && <p>{request.message}</p>}
      {(request.kind === "confirm" || request.kind === "choice") && request.warning && (
        <p className={styles.warning} data-dialog-warning="">
          {request.warning}
        </p>
      )}
      {pictures.length > 0 && (
        <div className={styles.pictures}>
          {pictures.map(({ label, url }) => (
            <figure key={label}>
              <img src={url} alt={label} />
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {notes.length > 0 && (
        <ul className={styles.notes}>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {details.map(({ title, items }) => (
        <section key={title} className={styles.list}>
          <h3>{title}</h3>
          <ul>
            {items.map((item, index) =>
              typeof item === "string" ? (
                <li key={`${index}:${item}`}>{item}</li>
              ) : (
                <li key={`${index}:${item.label}`}>
                  <button type="button" className={styles.link} onClick={item.show}>
                    {item.label}
                  </button>
                </li>
              ),
            )}
          </ul>
        </section>
      ))}
      {isPrompt && (
        <TextField ref={input} label={request.title} value={value} onChange={setValue} />
      )}
      {isPrompt && request.hint && <p className={styles.hint}>{request.hint}</p>}
      {stacked && (
        <div className={styles.stack}>
          {request.choices.map((choice) => (
            <Button key={choice.id} kind={kindOf(choice)} onClick={() => dialogs.answer(choice.id)}>
              {choice.label}
            </Button>
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function DialogHost() {
  const { dialogs } = useWorkbench();
  const request = useSyncExternalStore(dialogs.subscribe, dialogs.getSnapshot);
  // The last dialog gone: the keyboard back where it was, see `Dialogs.focusBack`.
  const showing = request !== undefined;
  useEffect(() => {
    if (!showing) dialogs.focusBack();
  }, [showing, dialogs]);
  if (!request) return null;
  if (request.kind === "progress") return <Waiting key={request.id} request={request} />;
  if (request.kind === "bothChanged")
    return <BothChangedDialog key={request.id} request={request} />;
  if (request.kind === "form") return <Form key={request.id} request={request} />;
  if (request.kind === "newProject") return <NewProjectDialog key={request.id} request={request} />;
  if (request.kind === "export") return <ExportDialog key={request.id} request={request} />;
  return <Question key={request.id} request={request} />;
}
