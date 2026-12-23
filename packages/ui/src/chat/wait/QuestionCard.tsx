import { MessageCircleQuestion } from "lucide-react";
import { useId, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import type { Question } from "./question.ts";
import { WaitCard } from "./WaitCard.tsx";
import styles from "./wait.module.css";

/**
 * A question of AI: what it asks, and its answers, what each means in a line under it. A pick
 * goes as the next message; people can also answer in the box of the chat, which says so. With the
 * focus on the card, the number of an answer picks it, ← and → go from answer to answer, and
 * Enter sends the one that has it.
 */
export function QuestionCard({ question }: { readonly question: Question }) {
  const { chat } = useWorkbench();
  const { t } = useTranslation();
  const id = useId();
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const options = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[data-testid="chat-question-option"]',
      ),
    ];
    if (options.length === 0) return;
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next =
      at < 0 ? (step > 0 ? 0 : options.length - 1) : (at + step + options.length) % options.length;
    event.preventDefault();
    options[next]?.focus();
  };
  return (
    <WaitCard
      kind="question"
      icon={<MessageCircleQuestion size={13} aria-hidden />}
      title={t("chat.question.title")}
      said={`${t("chat.question.title")}：${question.question}`}
      testId="chat-question"
      onKeyDown={onKeyDown}
      numbered={question.options.map(
        ({ label }) =>
          () =>
            void chat.send(label),
      )}
    >
      <p className={styles.question}>{question.question}</p>
      <div
        className={styles.options}
        // With words under them, each answer has a line of its own.
        data-told={question.options.some(({ detail }) => detail) || undefined}
        role="group"
        aria-label={question.question}
      >
        {question.options.map(({ label, detail }, index) => (
          <div key={label} className={styles.answer}>
            <button
              type="button"
              className={`${styles.button} ${styles.option}`}
              data-testid="chat-question-option"
              aria-keyshortcuts={String(index + 1)}
              aria-describedby={detail ? `${id}-${index}` : undefined}
              onClick={() => void chat.send(label)}
            >
              <span className={styles.optionNumber} aria-hidden>
                {index + 1}
              </span>
              <span>{label}</span>
            </button>
            {detail && (
              <span className={styles.meaning} id={`${id}-${index}`}>
                {detail}
              </span>
            )}
          </div>
        ))}
      </div>
    </WaitCard>
  );
}
