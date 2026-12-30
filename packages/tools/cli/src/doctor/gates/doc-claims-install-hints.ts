/**
 * The doc-claims gate's check of "X is not installed" messages: a project may
 * use any package manager, so a hint written for Bun has to be right for the
 * others too, a command on a line of its own is pasted as it is, and only a
 * package that is missing may be called missing.
 */
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import type { Finding } from '../types'
import { commandDocFiles, commandSourceFiles, stringLiteralText } from './doc-claims-runner-commands'

/** How many lines around the command may name the other package managers. */
const NEAR = 4

/** How many lines above the command its `catch` may stand. */
const CATCH = 12

/**
 * Sources whose text is written for Bun on purpose, each with the reason: the
 * file decides elsewhere which package manager the reader uses.
 */
export const INSTALL_HINT_ALLOWANCES: ReadonlyMap<string, string> = new Map([
  ['packages/tools/cli/src/package-manager.ts', 'the commands of each package manager, chosen by the lockfile'],
  ['packages/zero/create-zero/src/package-manager.ts', 'the commands of each package manager, chosen by the one that runs it'],
  ['packages/tools/cli/src/doctor/gates/doc-claims-install-hints.ts', 'the rules themselves'],
])

interface HintFault {
  code: string
  says: string
  fix: string
}

/** The start of a command that adds a package. */
const ADDS = /\b(?:bun|npm|pnpm|yarn) (?:add|install|i)\b/

/** The commands of a line, each up to the next one. */
const commandsOf = (line: string): string[] => line.split(new RegExp(`(?=${ADDS.source})`)).filter((part) => ADDS.test(part))

/** The flag, before anything that ends the command: a quote, a bracket, a cell of a table, the end of a sentence. */
const DEV_FLAG = /^(?:[^`'"&,;#\\|()\]<.]|\.(?! ))*\s(?:-d|--dev|--development)(?![\w-])/

/** What is wrong with the flag of a command on this line, or null. */
function flagFaultOf(line: string): HintFault | null {
  if (!commandsOf(line).some((command) => DEV_FLAG.test(command))) return null

  return {
    code: 'doc-claims/install-hint-dev-flag',
    says: '`-d`, `--dev` and `--development` mean "development dependency" in Bun, but not in every package manager: npm installs a normal dependency',
    fix: 'Write `-D`, which all of them know.',
  }
}

/** What is wrong with the hint on line `at`, or null. `lines` are the texts of the file, `code` is all of it. */
function faultOf(lines: readonly string[], code: readonly string[], at: number): HintFault | null {
  const line = lines[at] as string
  const flagFault = flagFaultOf(line)
  if (flagFault || !line.includes('bun add')) return flagFault
  if (/\bcatch \{/.test(code.slice(Math.max(0, at - CATCH), at + 1).join('\n'))) {
    return {
      code: 'doc-claims/install-hint-hides-error',
      says: 'the `catch` does not look at the error, so every failure to load the package reads as "not installed"',
      fix: 'Ask `isPackageMissing` (`@pyreon/ansi/missing-package`), pass the error on as `cause`, and throw any other error as it is.',
    }
  }
  // Up to the end of the line it prints: `\\n` in the text of a string.
  const command = line.slice(line.indexOf('bun add')).split('\\n')[0] as string
  // The command is alone on its line: nothing but spaces or a line break before it.
  if (/(?:^|\\n)['"`\s]*bun add/.test(line.trimStart()) && /^bun add[^`'"]*\(/.test(command)) {
    return {
      code: 'doc-claims/install-hint-not-pasteable',
      says: 'the command stands on a line of its own with a remark behind it, so the pasted line fails in a shell',
      fix: 'Put "(with Bun here; npm, pnpm and yarn work too)" into the sentence before the command.',
    }
  }
  if (!/\bnpm\b/.test(lines.slice(Math.max(0, at - NEAR), at + NEAR + 1).join('\n'))) {
    return {
      code: 'doc-claims/install-hint-bun-only',
      says: 'the hint reads as if only Bun could install the package',
      fix: 'Add "(or npm/pnpm/yarn)" behind the command, or name them in the sentence before it.',
    }
  }

  return null
}

/**
 * Every hint in the text of published source that is wrong for another package
 * manager, and every such flag in the README of a package. A README may name
 * only Bun: its reader changes the first word, and `-d` stays behind.
 */
export function findBunOnlyInstallHints(repoRoot: string): Finding[] {
  const findings: Finding[] = []
  const readmes = commandDocFiles(repoRoot).filter((file) => relative(repoRoot, file).startsWith('packages'))
  for (const filePath of [...commandSourceFiles(repoRoot), ...readmes]) {
    const raw = readFileSync(filePath, 'utf8')
    const relPath = relative(repoRoot, filePath).split('\\').join('/')
    if (!ADDS.test(raw) || INSTALL_HINT_ALLOWANCES.has(relPath)) continue
    const isReadme = filePath.endsWith('.md')
    const lines = (isReadme ? raw : stringLiteralText(raw, filePath)).split('\n')
    const code = raw.split('\n')
    for (const [at, line] of lines.entries()) {
      const fault = isReadme ? flagFaultOf(line) : faultOf(lines, code, at)
      if (!fault) continue
      findings.push({
        category: 'documentation',
        severity: 'error',
        code: fault.code,
        gate: 'doc-claims',
        message: `${relPath}:${at + 1}: ${fault.says}.`,
        location: { path: filePath, relPath },
        fix: fault.fix,
      })
    }
  }

  return findings
}
