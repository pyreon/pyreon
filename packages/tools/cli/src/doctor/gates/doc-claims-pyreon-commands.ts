/**
 * The doc-claims gate's check that every `pyreon <command>` a reader is told to run exists. About 20 changelogs, two docs
 * pages and an error text named `pyreon doctor diagnose` before the CLI had it.
 *
 * Read: the docs content, every README, the changesets (the next changelog) and the text inside published source, which
 * holds the manifests and the error messages. Released changelogs are history and stay as they are.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { COMMANDS, DOCTOR_COMMANDS } from '../../command-names'
import type { Finding } from '../types'
import { commandDocFiles, commandSourceFiles, stringLiteralText } from './doc-claims-runner-commands'

/**
 * `pyreon <word>` where it is written as a command: at the start of a code span, a string or a line, behind a prompt, a
 * package runner or `&&`. In running text ("the pyreon plugin") the word before it is another one, or a wrapped line
 * starts with it, so on a page the start of a line counts only inside a code block (`inCodeBlock`).
 */
const COMMAND =
  /(?:^[ \t]*(?:\$ )?|[`'"][ \t]*|&& |\b(?:npx|bunx|pnpx|dlx|exec|yarn)[ ]+(?:(?:-y|--yes)[ ]+)?)(?:@pyreon\/cli(?:@[\w.-]+)?|pyreon)[ ]+([a-z][\w-]*)(?:[ ]+([a-z][\w-]*))?/gm

/** The unknown command of a match, or undefined. After `doctor` only a word that is no flag counts. */
function unknownCommand(command: string, next: string | undefined): string | undefined {
  if (!COMMANDS.includes(command)) return command

  return command === 'doctor' && next !== undefined && !DOCTOR_COMMANDS.includes(next) ? `doctor ${next}` : undefined
}

/** Whether `at` is inside a fenced block of a Markdown page: an odd number of fences stands before it. */
function inCodeBlock(page: string, at: number): boolean {
  return (page.slice(0, at).match(/^[ \t]*(?:```|~~~)/gm)?.length ?? 0) % 2 === 1
}

function changesetFiles(repoRoot: string): string[] {
  const dir = join(repoRoot, '.changeset')

  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => join(dir, f)) : []
}

export function findUnknownPyreonCommands(repoRoot: string): Finding[] {
  const findings: Finding[] = []
  const scan = (path: string, isSource: boolean): void => {
    const raw = readFileSync(path, 'utf8')
    // Checked before parsing, which is what this scan costs: blanking the code cannot add an unknown command.
    if (![...raw.matchAll(COMMAND)].some((m) => unknownCommand(m[1] as string, m[2]) !== undefined)) return
    const text = isSource ? stringLiteralText(raw, path) : raw
    const relPath = relative(repoRoot, path)
    for (const m of text.matchAll(COMMAND)) {
      const command = unknownCommand(m[1] as string, m[2])
      if (command === undefined) continue
      if (path.endsWith('.md') && /^[ \t]*(?:@pyreon\/cli|pyreon)/.test(m[0]) && !inCodeBlock(text, m.index)) continue
      const at = m.index + m[0].search(/pyreon/)
      findings.push({
        category: 'documentation',
        severity: 'error',
        code: 'doc-claims/unknown-pyreon-command',
        gate: 'doc-claims',
        message: `${relPath}:${text.slice(0, at).split('\n').length}: \`pyreon ${command}\` does not exist.`,
        location: { path, relPath },
        fix: `Name a command that exists (${COMMANDS.join(', ')}; behind doctor: ${DOCTOR_COMMANDS.join(', ')}), or add it to the CLI and to command-names.ts.`,
      })
    }
  }
  for (const f of [...commandDocFiles(repoRoot), ...changesetFiles(repoRoot)]) scan(f, false)
  for (const f of commandSourceFiles(repoRoot)) scan(f, true)

  return findings
}
