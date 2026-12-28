/**
 * What a command says about a path it was given that does not exist. Every
 * command that takes paths reports it here: a mistyped path must not look like
 * a clean run.
 */
import { ghaAnnotation } from './gha.ts'
import { finding } from './layout.ts'
import { createTerm } from './term.ts'

const FIX = 'pass an existing file or directory'

const problem = (path: string): string => `path not found: ${path}`

/** One error per path on stderr, so that a `--json` report on stdout stays JSON. */
export function reportMissing(command: string, missing: readonly string[]): void {
  const t = createTerm({ isTTY: Boolean(process.stderr.isTTY) })
  for (const path of missing) {
    const error = { severity: 'error', source: command, message: problem(path), fix: FIX } as const
    process.stderr.write(`${finding(t, error, { indent: 0, width: t.width }).join('\n')}\n`)
  }
}

/** The same for `--gha`: one `::error` annotation per path. */
export const missingAnnotations = (command: string, missing: readonly string[]): string[] =>
  missing.map((path) => ghaAnnotation({ level: 'error', title: command, message: `${problem(path)} — ${FIX}` }))
