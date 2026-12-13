import type { Rendered, TextLine } from '../modules/app/index.js';

/** Prints one line on its stream. */
export function printLine(line: TextLine): void {
  if (line.err) console.error(line.text);
  else console.log(line.text);
}

/** Prints rendered lines on their streams and sets the exit code when the action failed. */
export function printRendered(r: Rendered): void {
  for (const line of r.lines) printLine(line);
  if (r.failed) process.exitCode = 1;
}
