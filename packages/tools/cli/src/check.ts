/**
 * `pyreon check [paths...]` — fast, terminal-native Pyreon anti-pattern scan.
 *
 * Runs the compiler's static detectors over source files and prints each
 * finding with its inline fix:
 *   - `detectPyreonPatterns` — "using Pyreon wrong" footguns (signal-write-as-call,
 *     props-destructured, for-missing-by, …)
 *   - `detectReactPatterns`  — "from React" mistakes (useState, className, …)
 *
 * With no path args it scans the git-changed `.ts`/`.tsx` files (the pre-commit
 * inner-loop case); pass explicit files/dirs to scope it anywhere. Exits
 * non-zero when anything fires or a given path does not exist, so it doubles
 * as a pre-commit / CI gate.
 *
 * Distinct from `pyreon doctor` (whole-project health + gates, slower) and
 * `pyreon lint` (the `@pyreon/lint` rule set): `check` is the fast, file-scoped
 * COMPILER-detector pass — the terminal-native twin of the MCP `validate` tool.
 * `--fix` applies the mechanically-safe auto-fixes (`migratePyreonCode` +
 * `migrateReactCode`) in place.
 *
 * Output: human text in the shared `@pyreon/ansi` theme (header, each
 * finding as `✗ code · message` / `↳ file:line:col` / `fix:`, verdict
 * last), `--json` for tools (byte-stable, locked) and
 * `--gha` for GitHub annotations.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import {
  createTerm,
  finding as findingLines,
  formatElapsed,
  ghaAnnotation,
  header,
  missingAnnotations,
  nothingTo,
  plural,
  reportMissing,
  skippedLines,
  skippedNote,
  type Term,
  verdict,
  writeOut,
} from '@pyreon/ansi'
import type { CompatLayer } from '@pyreon/lint/internal'
import { type Finders, pyreonFindings } from './compat-findings'
import { changedFiles, listPaths } from './project-files'

export interface CheckOptions {
  /** Explicit file/dir args (may be empty → git-changed files). */
  paths: string[]
  cwd: string
  json: boolean
  fix: boolean
  /** GitHub Actions annotations instead of text (`--gha`). */
  gha?: boolean | undefined
}

export interface Finding {
  file: string
  line: number
  column: number
  code: string
  /** `syntax`: the file does not parse, so the detectors cannot vouch for it. */
  source: 'pyreon' | 'react' | 'syntax'
  message: string
  suggested: string
  fixable: boolean
}

const isSource = (f: string): boolean => /\.(?:tsx?|jsx?)$/.test(f) && !f.endsWith('.d.ts')

interface Targets {
  files: string[]
  skipped: string[]
  /** Given paths that do not exist: the run fails. */
  missing: string[]
  fromGit: boolean
}

function resolveTargets(opts: CheckOptions): Targets {
  if (opts.paths.length === 0) {
    const files = changedFiles(opts.cwd).filter(isSource).map((path) => join(opts.cwd, path))

    return { files, skipped: [], missing: [], fromGit: true }
  }

  return { ...listPaths(opts.cwd, opts.paths, isSource), fromGit: false }
}

type Analyze = typeof import('@pyreon/compiler/analyze')

/**
 * Both detector sets' findings for one file, each behind its cheap pre-filter.
 * `layer`: the compat layer that runs the file, whose framework's code is right in it.
 */
function detectFindings(analyze: Analyze & Finders, code: string, file: string, layer: CompatLayer | null): Finding[] {
  const out: Finding[] = []
  if (analyze.hasPyreonPatterns(code)) {
    for (const d of pyreonFindings(analyze, code, file, layer)) {
      out.push({ file, line: d.line, column: d.column, code: d.code, source: 'pyreon', message: d.message, suggested: d.suggested, fixable: d.fixable })
    }
  }
  if (layer === null && analyze.hasReactPatterns(code)) {
    for (const d of analyze.detectReactPatterns(code, file)) {
      out.push({ file, line: d.line, column: d.column, code: d.code, source: 'react', message: d.message, suggested: d.suggested, fixable: d.fixable })
    }
  }

  return out
}

/** The finding for a file that does not parse (its first syntax error), or null. */
function syntaxErrorFinding(
  file: string,
  errors: ReadonlyArray<{ message: string; line: number; column: number }>,
): Finding | null {
  const first = errors[0]
  if (!first) return null
  const more = errors.length - 1
  const moreText = more > 0 ? ` (${more} more syntax error${more === 1 ? '' : 's'} in this file)` : ''

  return {
    file,
    line: first.line,
    column: first.column,
    code: 'syntax-error',
    source: 'syntax',
    message: `${first.message}${moreText} The file does not parse, so the detectors cannot vouch for it.`,
    suggested: 'fix the syntax error, then run pyreon check again',
    fixable: false,
  }
}

/** Checks the files, prints the report, and returns the exit code: 1 for a finding or a given path that does not exist. */
export async function check(opts: CheckOptions): Promise<number> {
  const targets = resolveTargets(opts)
  const findingCount = await checkFiles(opts, targets)
  // Last, so that the reason for the exit code is the last thing printed.
  reportMissing('pyreon check', targets.missing)

  return findingCount > 0 || targets.missing.length > 0 ? 1 : 0
}

/** The scan and its report. Returns the number of findings. */
async function checkFiles(opts: CheckOptions, { files, skipped, missing, fromGit }: Targets): Promise<number> {
  const analyze = await import('@pyreon/compiler/analyze')
  const { migratePyreonCode, migrateReactCode, findSyntaxErrors } = analyze

  const started = performance.now()

  if (files.length === 0) {
    if (opts.json) {
      await writeOut(JSON.stringify({ findings: [], fileCount: 0, findingCount: 0, fixedCount: 0, skipped }, null, 2))
    } else if (opts.gha) {
      const annotations = renderCheckGha([], skipped, missing)
      if (annotations) await writeOut(annotations)
    } else {
      await writeOut(renderCheckEmpty(createTerm(), fromGit, skipped))
    }

    return 0
  }

  const { compatLayerOf, inNativeComponent } = await import('@pyreon/lint/internal')
  let fixedCount = 0
  const findings: Finding[] = []

  for (const abs of files) {
    let code: string
    try {
      code = readFileSync(abs, 'utf8')
    } catch {
      continue
    }
    const rel = relative(opts.cwd, abs) || abs
    const layer = compatLayerOf(abs, code)

    // The detectors parse with a recovering parser, so a file that does not
    // parse yields no findings and would pass. Its first syntax error is a
    // finding instead, and `--fix` leaves it alone (a codemod over a mangled
    // tree can corrupt it). The detectors still run on what did parse.
    const syntaxError = syntaxErrorFinding(rel, findSyntaxErrors(code, rel))
    if (syntaxError) findings.push(syntaxError)

    if (opts.fix && !syntaxError) {
      const p = migratePyreonCode(code, rel)
      // In an app on a compat layer React is what the code is written in, and not what is left to migrate.
      const r = layer === null ? migrateReactCode(p.code, rel) : { code: p.code, changes: [], manual: [] }
      const fixedCode = r.code
      const n = p.changes.length + r.changes.length
      if (n > 0 && fixedCode !== code) {
        writeFileSync(abs, fixedCode, 'utf8')
        fixedCount += n
        code = fixedCode
      }
      // What the React migration left unconverted is not re-detectable from the
      // rewritten file (a state read at setup level is valid Pyreon that simply
      // never updates), so report it here, positioned in the written file.
      for (const m of r.manual) {
        findings.push({ file: rel, line: m.line, column: m.column, code: 'not-migrated', source: 'react', message: m.message, suggested: m.suggested, fixable: false })
      }
    }

    // Re-detect on the (possibly fixed) code so `--fix` reports only what remains.
    findings.push(...detectFindings({ ...analyze, inNativeComponent }, code, rel, layer))
  }

  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column)

  if (opts.json) {
    await writeOut(JSON.stringify({ findings, fileCount: files.length, findingCount: findings.length, fixedCount, skipped }, null, 2))
    return findings.length
  }

  if (opts.gha) {
    await writeOut(renderCheckGha(findings, skipped, missing))
    return findings.length
  }

  await writeOut(
    renderCheckText(createTerm(), {
      findings,
      fileCount: files.length,
      skipped,
      fixedCount,
      fromGit,
      fix: opts.fix,
      elapsedMs: performance.now() - started,
      cwd: opts.cwd,
    }),
  )

  return findings.length
}

/** What `renderCheckText` needs: the run's result, not its IO. */
export interface CheckRun {
  findings: readonly Finding[]
  fileCount: number
  /** What a scanned directory left out by its name, from `cwd`. */
  skipped?: readonly string[]
  fixedCount: number
  fromGit: boolean
  fix: boolean
  elapsedMs: number
  /** Resolves each relative path for its OSC 8 link. */
  cwd: string
}

/** The empty run: nothing changed (git default) and nothing matched (paths) have different remedies. */
export const renderCheckEmpty = (t: Term, fromGit: boolean, skipped: readonly string[] = []): string =>
  [
    fromGit
      ? nothingTo(t, 'No changed .ts/.tsx files to check', 'pass paths explicitly: pyreon check src/')
      : nothingTo(t, 'No source files matched', 'pass a .ts/.tsx/.js/.jsx file or a directory'),
    ...skippedLines(t, 'pyreon check', skipped),
  ].join('\n')

/**
 * The human report: header, then each finding as `✗ code · message` /
 * `↳ file:line:col` (an OSC 8 link) / `fix: …` (rule 4), sorted by file,
 * line and column, then the verdict.
 */
export function renderCheckText(t: Term, run: CheckRun): string {
  const scope = run.fromGit ? 'git-changed files' : 'paths'
  const lines = [header(t, 'pyreon check', `${plural(run.fileCount, 'file')} ${t.sym('bullet')} ${scope}${run.fix ? ` ${t.sym('bullet')} --fix` : ''}`)]
  if (run.fixedCount > 0) {
    lines.push(`  ${t.ok(t.sym('ok'))} applied ${plural(run.fixedCount, 'auto-fix', 'auto-fixes')}`)
  }
  const elapsed = formatElapsed(run.elapsedMs)
  if (run.findings.length === 0) {
    lines.push(...skippedLines(t, 'pyreon check', run.skipped), '', verdict(t, 'ok', `no Pyreon anti-patterns in ${plural(run.fileCount, 'file')}`, [elapsed]))
    return lines.join('\n')
  }
  for (const f of run.findings) {
    lines.push('')
    const fix = f.suggested
      ? `${f.suggested}${f.fixable ? ` ${t.dim('(auto-fixable: run with --fix)')}` : ''}`
      : f.fixable
        ? 'run with --fix'
        : undefined
    lines.push(
      ...findingLines(
        t,
        {
          severity: 'error',
          source: f.source === 'react' ? `react:${f.code}` : f.code,
          message: f.message,
          location: {
            path: f.file,
            abs: isAbsolute(f.file) ? f.file : resolve(run.cwd, f.file),
            line: f.line,
            column: f.column,
          },
          fix,
        },
        { indent: 2, width: t.width },
      ),
    )
  }
  const fileWord = new Set(run.findings.map((f) => f.file)).size
  const fixable = run.findings.filter((f) => f.fixable).length
  lines.push(
    ...skippedLines(t, 'pyreon check', run.skipped),
    '',
    verdict(t, 'err', `${plural(run.findings.length, 'finding')} in ${plural(fileWord, 'file')}`, [
      fixable > 0 && `${fixable} auto-fixable with --fix`,
      `${plural(run.fileCount, 'file')} checked`,
      elapsed,
    ]),
  )

  return lines.join('\n')
}

/** `--gha`: one `::error` annotation per finding, the fix after an em dash, one per missing path, and a notice for what was not checked. */
export const renderCheckGha = (findings: readonly Finding[], skipped: readonly string[] = [], missing: readonly string[] = []): string => {
  const annotations = findings.map((f) =>
    ghaAnnotation({
      level: 'error',
      title: f.source === 'react' ? `react:${f.code}` : f.code,
      file: f.file,
      line: f.line,
      column: f.column,
      message: f.suggested ? `${f.message} — ${f.suggested}` : f.message,
    }),
  )
  annotations.push(...missingAnnotations('pyreon check', missing))
  if (skipped.length > 0) annotations.push(ghaAnnotation({ level: 'notice', title: 'pyreon check', message: skippedNote('pyreon check', skipped) }))

  return annotations.join('\n')
}
