import styles from "./Logo.module.css";

/*
 * The mark of AnimaQuill: a play sign written in one stroke, heavy where the pen comes down and
 * thrown off at its end. Also in `packages/web/public` (icon.svg and the pictures of the app).
 */
const STEM_AND_TURN =
  "M2.9 21C2.5 15.6 2.5 9.6 2.9 5.4C3.2 2.5 5.4 1.5 7.7 2.7C12.2 5.1 17 7.9 21 10.6C23 12 22.8 14.1 20.7 15.2";
const INSIDE = "14.2 10.7 10.9 8.7 7.5 6.8C7.2 11 7.2 15.8 7.5 20.7Z";
const WHOLE = `${STEM_AND_TURN}C17.2 17 13.6 18.6 10.2 21.4L9.4 20.3C11.6 17.4 14.5 15.2 17.6 12.9C${INSIDE}`;
/** The stroke ends early, where a point of light goes on for it. */
const SHORT = `${STEM_AND_TURN}C18.9 16.1 17.1 17 15.4 17.9L13.7 15.9C15 14.9 16.3 13.9 17.6 12.9C${INSIDE}`;

interface LogoProps {
  readonly size?: number;
  /** AI is at work: the end of the stroke lights up. */
  readonly lit?: boolean;
  /** Read out, where nothing next to it says the name. */
  readonly label?: string;
}

export function Logo({ size = 18, lit = false, label }: LogoProps) {
  return (
    <svg
      className={styles.logo}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      data-lit={lit ? "" : undefined}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <path d={lit ? SHORT : WHOLE} />
      {lit && <circle className={styles.light} cx="11.4" cy="19.4" r="2.5" />}
    </svg>
  );
}
