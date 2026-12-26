import { createTerm, type Term } from './term.ts'
import { wrap } from './layout.ts'

/** A note in a report: a blank line, then the text behind an info sign, wrapped. */
export function noteLines(t: Term, text: string): string[] {
  const wrapped = wrap(text, t.width, t.width - 4, '    ')

  return ['', `  ${t.info(t.sym('info'))} ${wrapped[0] ?? ''}`, ...wrapped.slice(1)]
}

/** What a command says about the code it left out: a folder name can be wrong about your own code. */
export const skippedNote = (command: string, skipped: readonly string[]): string =>
  `Skipped ${nameSkipped(skipped)}. The folder name says build output, or git ignores it. If it is your own code, pass the path: ${command} ${skipped[0]}`

/** `lib/, out/ and 3 more`. */
export function nameSkipped(skipped: readonly string[]): string {
  const more = skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''

  return `${skipped.slice(0, 5).join(', ')}${more}`
}

/** The note about the code that `command` left out, or nothing. */
export const skippedLines = (t: Term, command: string, skipped: readonly string[] = []): string[] =>
  skipped.length === 0 ? [] : noteLines(t, skippedNote(command, skipped))

/** The same note on stderr, for a command whose stdout can be JSON. */
export function reportSkipped(command: string, skipped: readonly string[] = []): void {
  const lines = skippedLines(createTerm({ isTTY: Boolean(process.stderr.isTTY) }), command, skipped)
  if (lines.length > 0) process.stderr.write(`${lines.join('\n')}\n`)
}
