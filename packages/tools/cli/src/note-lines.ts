import { type Term, wrap } from '@pyreon/ansi'
import { skippedNote } from './project-files'

/** A note in a report: a blank line, then the text behind an info sign, wrapped. */
export function noteLines(t: Term, text: string): string[] {
  const wrapped = wrap(text, t.width, t.width - 4, '    ')

  return ['', `  ${t.info(t.sym('info'))} ${wrapped[0] ?? ''}`, ...wrapped.slice(1)]
}

/** The note about the code that `command` left out, or nothing. */
export const skippedLines = (t: Term, command: string, skipped: readonly string[] = []): string[] =>
  skipped.length === 0 ? [] : noteLines(t, skippedNote(command, skipped))
