import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { isBuildOutput } from '@pyreon/compiler/build-output'
import { AstCache } from './cache'
import { createIgnoreFilter, type IgnoreFilter } from './config/ignore'
import { loadConfig, loadConfigFromPath } from './config/loader'
import { getPreset } from './config/presets'
import { groupOf } from './rules/groups'
import { allRules } from './rules/index'
import { applyFileFixes, lintFile } from './runner'
import type {
  ConfigDiagnostic,
  LintConfig,
  LintConfigFile,
  LintFileResult,
  LintOptions,
  LintResult,
  RuleMeta,
  RuleOptions,
  Severity,
} from './types'
import { hasJsExtension } from './utils/index'
import { diagnoseUnknownConfigKeys } from './utils/unknown-config'

/** What a run reads, and what it leaves out. */
interface Scope {
  isIgnored: IgnoreFilter
  include?: string[] | undefined
  exclude?: string[] | undefined
  /** The walk adds each folder here that it left out as build output, absolute. */
  skipped: string[]
}

/** `build/` is often a folder of hand-written scripts. A generated one is in `.gitignore`, which the walk reads. */
const isSkippedOutput = (dir: string, entry: string, siblings: string[]): boolean =>
  entry !== 'build' && isBuildOutput(dir, entry, siblings)

function matchesPatterns(
  filePath: string,
  include?: string[] | undefined,
  exclude?: string[] | undefined,
): boolean {
  if (exclude) {
    for (const pattern of exclude) {
      if (filePath.includes(pattern)) return false
    }
  }
  if (include && include.length > 0) {
    for (const pattern of include) {
      if (filePath.includes(pattern)) return true
    }

    return false
  }

  return true
}

function* walkDirectory(dir: string, scope: Scope): Generator<string> {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    // An unreadable directory (permissions) is skipped, not fatal. Not
    // portably triggerable in a unit test (needs a chmod-000 dir).
    /* v8 ignore next */
    return
  }
  for (const entry of entries) {
    if (entry.startsWith('.') || entry === 'node_modules') continue
    const full = join(dir, entry)
    if (isSkippedOutput(dir, entry, entries)) scope.skipped.push(full)
    else yield* walkEntry(full, scope)
  }
}

function* walkEntry(full: string, scope: Scope): Generator<string> {
  const { isIgnored, include, exclude } = scope
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(full)
  } catch {
    return
  }
  if (stat.isDirectory()) {
    if (!isIgnored(full, true)) yield* walkDirectory(full, scope)
  } else if (
    stat.isFile() &&
    hasJsExtension(full) &&
    matchesPatterns(full, include, exclude) &&
    !isIgnored(full)
  ) {
    yield full
  }
}

/**
 * Merge a config FILE onto its preset(s): preset → `groups` → `settings` →
 * per-rule entries → CLI overrides. The one place this order lives, so the CLI,
 * `--why-off`, the LSP and the parallel driver cannot disagree about which rules
 * are on.
 *
 * @example
 * ```ts
 * const config = resolveLintConfig(loadConfig(process.cwd()))
 * ```
 */
export function resolveLintConfig(
  fileConfig: LintConfigFile | null | undefined,
  overrides: Pick<LintOptions, 'preset' | 'ruleOverrides' | 'ruleOptionsOverrides'> = {},
): LintConfig {
  const presetName = overrides.preset ?? fileConfig?.preset ?? 'recommended'
  const config = getPreset(presetName)

  // Group-level severity, applied BEFORE per-rule entries so an explicit rule
  // always wins over its group. `{ "groups": { "a11y": "off" } }` silences 15
  // rules without listing them.
  if (fileConfig?.groups) {
    for (const rule of allRules) {
      const groupSeverity = fileConfig.groups[groupOf(rule.meta)]
      if (groupSeverity !== undefined) config.rules[rule.meta.id] = groupSeverity
    }
  }

  // Project-wide shared options. Seeded into a rule's options by the runner,
  // and only for the keys that rule's own schema declares — see
  // `LintConfigFile.settings`.
  if (fileConfig?.settings) config.settings = fileConfig.settings

  // Merge config file rule overrides. Entries can be a bare severity or a
  // `[severity, options]` tuple — passed through verbatim; the runner
  // normalizes at use-site.
  if (fileConfig?.rules) {
    for (const [id, entry] of Object.entries(fileConfig.rules)) {
      config.rules[id] = entry
    }
  }

  // CLI rule severity overrides (highest priority for severity).
  if (overrides.ruleOverrides) {
    for (const [id, severity] of Object.entries(overrides.ruleOverrides)) {
      config.rules[id] = severity
    }
  }

  config.named = [...Object.keys(fileConfig?.rules ?? {}), ...Object.keys(overrides.ruleOverrides ?? {})]

  // CLI rule options overrides (`--rule-options id='{json}'`). Merged
  // on top of any options already configured for the rule. If the rule
  // is currently bare-severity, we promote it to tuple form using its
  // existing severity (or `recommended` default if not present).
  if (overrides.ruleOptionsOverrides) {
    for (const [id, optionOverrides] of Object.entries(overrides.ruleOptionsOverrides)) {
      const existing = config.rules[id]
      const [currentSeverity, currentOptions]: [Severity, RuleOptions] = Array.isArray(existing)
        ? [existing[0] as Severity, (existing[1] ?? {}) as RuleOptions]
        : [(existing ?? 'off') as Severity, {}]
      if (currentSeverity === 'off') continue
      config.rules[id] = [
        currentSeverity,
        { ...currentOptions, ...optionOverrides },
      ] as const
    }
  }

  return config
}

function buildConfig(options: LintOptions): {
  config: LintConfig
  include: string[] | undefined
  exclude: string[] | undefined
  isIgnored: IgnoreFilter
} {
  const cwd = resolve('.')
  const fileConfig = options.config ? loadConfigFromPath(options.config) : loadConfig(cwd)
  return {
    config: resolveLintConfig(fileConfig, options),
    include: fileConfig?.include,
    exclude: fileConfig?.exclude,
    isIgnored: createIgnoreFilter(cwd, options.ignore),
  }
}

function gatherFiles(paths: string[], scope: Omit<Scope, 'skipped'>): { files: string[]; skipped: string[] } {
  const files: string[] = []
  const skipped: string[] = []
  for (const p of paths) {
    const resolved = resolve(p)
    let stat: ReturnType<typeof statSync>
    try {
      stat = statSync(resolved)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      const left: string[] = []
      files.push(...walkDirectory(resolved, { ...scope, skipped: left }))
      skipped.push(...withoutGitIgnored(resolved, left))
    } else if (stat.isFile() && !scope.isIgnored(resolved)) {
      files.push(resolved)
    }
  }

  return { files, skipped: skippedCode(skipped, files, scope) }
}

/** The names of the `folders` with code that no other path brought in, as in `pyreon-lint . lib`. */
function skippedCode(folders: string[], files: string[], scope: Omit<Scope, 'skipped'>): string[] {
  if (folders.length === 0) return []
  const read = new Set(files)
  const hasUnread = (folder: string): boolean => {
    for (const file of walkEntry(folder, { ...scope, skipped: [] })) if (!read.has(file)) return true

    return false
  }
  const names = folders.filter(hasUnread).map((folder) => `${relative(resolve('.'), folder).replaceAll('\\', '/')}/`)

  return [...new Set(names)].sort()
}

/**
 * The `folders` in `dir` without the ones git ignores: those are build output,
 * and naming them would only be noise. The linter's own ignore filter reads the
 * working directory's `.gitignore` and not those around it.
 */
function withoutGitIgnored(dir: string, folders: string[]): string[] {
  if (folders.length === 0) return []
  try {
    const out = execFileSync('git', ['check-ignore', '--stdin', '-z'], {
      cwd: dir,
      encoding: 'utf8',
      input: folders.map((folder) => relative(dir, folder)).join('\0'),
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const ignored = new Set(out.split('\0'))

    return folders.filter((folder) => !ignored.has(relative(dir, folder)))
  } catch {
    // Git ignores none of them, or there is no repository.
    return folders
  }
}

function countDiagnostics(fileResult: LintFileResult, results: LintResult): void {
  for (const d of fileResult.diagnostics) {
    if (d.severity === 'error') results.totalErrors++
    else if (d.severity === 'warn') results.totalWarnings++
    else if (d.severity === 'info') results.totalInfos++
  }
}

interface LintRun {
  config: LintConfig
  files: string[]
  /** {@link LintResult.skipped} */
  skipped: string[]
}

/**
 * Resolve everything a run needs BEFORE any file is read: the merged config
 * and the file list.
 *
 * Extracted so the parallel driver resolves config exactly once on the main
 * thread and ships it to workers as data — a worker that re-read the config
 * could silently disagree with its siblings about what is enabled.
 *
 * Internal: not part of the supported surface.
 */
export function _resolveRun(options: LintOptions): LintRun {
  const { config, ...scope } = buildConfig(options)

  return { config, ...gatherFiles(options.paths, scope) }
}

/**
 * Lint files and return results.
 *
 * @example
 * ```ts
 * import { lint } from "@pyreon/lint"
 *
 * const result = lint({ paths: ["src/"], preset: "recommended" })
 * console.log(result.totalErrors) // 0
 * ```
 */
export function lint(options: LintOptions): LintResult {
  return _lintRun(_resolveRun(options), options)
}

/** Lint the files of a resolved run in this process. */
export function _lintRun({ config, files, skipped }: LintRun, options: LintOptions): LintResult {
  const cache = new AstCache()

  // Keys that name nothing (a typo'd or removed rule id, a bad group name) are
  // reported BEFORE any file is read: such an entry is silently ignored
  // otherwise, which is indistinguishable from it working.
  const configDiagnostics: ConfigDiagnostic[] = diagnoseUnknownConfigKeys(
    options.config ? loadConfigFromPath(options.config) : loadConfig(resolve('.')),
    allRules.map((r) => r.meta.id),
    [...new Set(allRules.flatMap((r) => Object.keys(r.meta.schema ?? {})))],
  )
  const results: LintResult = {
    files: [],
    totalErrors: 0,
    totalWarnings: 0,
    totalInfos: 0,
    configDiagnostics,
    skipped,
  }

  for (const filePath of files) {
    let source: string
    try {
      source = readFileSync(filePath, 'utf-8')
    } catch {
      // A file that vanished/became unreadable between the walk and the read
      // is skipped. Not portably triggerable in a unit test.
      /* v8 ignore next */
      continue
    }
    const fileResult = lintFile(filePath, source, allRules, config, cache, configDiagnostics)
    if (options.fix) {
      const fixed = applyFileFixes(fileResult, source)
      if (fixed !== undefined) writeFileSync(filePath, fixed, 'utf-8')
    }
    if (options.quiet) {
      fileResult.diagnostics = fileResult.diagnostics.filter((d) => d.severity === 'error')
    }
    countDiagnostics(fileResult, results)
    results.files.push(fileResult)
  }

  return results
}

/**
 * List all available rules with their metadata.
 *
 * @example
 * ```ts
 * import { listRules } from "@pyreon/lint"
 *
 * for (const rule of listRules()) {
 *   console.log(`${rule.id} (${rule.severity}): ${rule.description}`)
 * }
 * ```
 */
export function listRules(): RuleMeta[] {
  return allRules.map((r) => r.meta)
}
