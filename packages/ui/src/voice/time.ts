const two = (value: number) => String(value).padStart(2, "0");

/** How long a voice is, as people count it: 0:07, 12:30. */
export function takeTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${two(whole % 60)}`;
}

/** The name of a voice, by when it was recorded. Without colons, which files cannot have. */
export function clockName(at: number): string {
  const date = new Date(at);
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join("-");
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(".")}`;
}
