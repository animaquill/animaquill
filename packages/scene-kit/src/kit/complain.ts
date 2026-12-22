/**
 * Tells about a mistake without stopping the rest of the scene: a title that is not there should not
 * take the chart with it. It lands in the list of problems, with the line it came from.
 */
export function complain(message: string): void {
  reportError(new Error(`aq/kit: ${message}`));
}
