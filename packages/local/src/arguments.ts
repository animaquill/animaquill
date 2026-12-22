/** What was wrong with the arguments, in one line: Node says it in English, by a code. */
export function misused(error: NodeJS.ErrnoException, command: string): string {
  const named = /'([^']*)'/.exec(error.message)?.[1] ?? "";
  const help = "运行 animaquill --help 看用法";
  switch (error.code) {
    case "ERR_PARSE_ARGS_UNKNOWN_OPTION":
      return `${command} 没有 ${named} 这个选项，${help}`;
    case "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL":
      return `${command} 后面不用写 ${named}，${help}`;
    case "ERR_PARSE_ARGS_INVALID_OPTION_VALUE":
      return `${command} 的选项 ${named} 写得不对，${help}`;
    default:
      return `${error.message}，${help}`;
  }
}
