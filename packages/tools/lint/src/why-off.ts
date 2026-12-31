import { existsSync, readFileSync } from 'node:fs'
import { finding, header, plural, verdict } from '@pyreon/ansi'
import { parseSync } from 'oxc-parser'
import type { TermChoice } from './reporter'
import { termFor } from './term-for'
import { allRules } from './rules/index'
import type { LintConfig, Rule, RuleMeta, RuleOptions, Severity } from './types'
import { compatLayerOf, goesByLayer, isSilentInCompat, projectLayers } from './utils/compat-layer'
import { getExtension, getLang, hasJsExtension } from './utils/index'
import { isProjectDependency } from './utils/project-deps'
import { isNear } from './utils/unknown-config'

/**
 * Answering "why isn't this rule firing?".
 *
 * A rule can be silently inert for five independent reasons, four of which
 * are invisible in config:
 *
 *   1. its severity is `off` (visible — the config says so)
 *   2. `meta.optIn` — a best-practice rule the user must ask for
 *   3. `meta.scope: 'monorepo'` — a rule about the Pyreon repo, not the framework
 *   4. `meta.requiresDependency` — the project doesn't use the library it covers
 *   5. `meta.notInCompat`, `meta.about`, `meta.aboutPackage` — a compat layer runs the file, and there the code is right
 *
 * They compose, so a rule is often off for two reasons at once and fixing one
 * changes nothing. Before this, the only way to find out was to read the rule
 * source. `pyreon-lint --why-off <rule>` reports every reason that applies,
 * each with the specific edit that lifts it.
 */

export interface OffReason {
  /** Stable, greppable class — branch on this, not on `detail`. */
  code:
    | 'unknown-rule'
    | 'severity-off'
    | 'opt-in'
    | 'monorepo-scope'
    | 'dependency-missing'
    | 'compat-layer'
  detail: string
  /** The one edit that lifts THIS reason. */
  fix: string
}

export interface RuleState {
  ruleId: string
  found: boolean
  /** Close matches, when the id was not found. */
  suggestions: string[]
  /** Resolved severity from the config, or `null` for an unknown rule. */
  severity: Severity | null
  /** True only when nothing at all is suppressing the rule. */
  willRun: boolean
  reasons: OffReason[]
  /** Configured `exemptPaths`, if any — reported, never evaluated here. */
  exemptPaths: string[]
}

function severityOf(entry: LintConfig['rules'][string] | undefined): Severity | undefined {
  if (entry === undefined) return undefined
  return Array.isArray(entry) ? (entry[0] as Severity) : (entry as Severity)
}

function optionsOf(entry: LintConfig['rules'][string] | undefined): RuleOptions {
  return Array.isArray(entry) ? ((entry[1] ?? {}) as RuleOptions) : {}
}

/** The reasons that lie in the project of `filePath`. `isNamed`: the config sets the rule by its id, which wins over the layer. */
function projectReasons({ meta }: Rule, filePath: string, isNamed: boolean): OffReason[] {
  const reasons: OffReason[] = []
  const dep = meta.requiresDependency
  if (dep && !isProjectDependency(filePath, dep)) {
    reasons.push({
      code: 'dependency-missing',
      detail: `This rule only applies to projects using \`${dep}\`, which is not a declared dependency here.`,
      fix: `Nothing to fix — the rule is correctly silent. Add \`${dep}\` if you meant to use it.`,
    })
  }

  const silent = !isNamed && goesByLayer(meta) && (silentInFile(meta, filePath) ?? silentInProject(meta, filePath))
  if (silent) {
    reasons.push({
      code: 'compat-layer',
      detail: silent,
      fix: `Nothing to fix — the rule is correctly silent. Set \`"${meta.id}"\` in .pyreonlintrc.json if you want it all the same.`,
    })
  }

  return reasons
}

const names = (all: readonly string[]): string => all.map((name) => `\`${name}\``).join(', ').replace(/, ([^,]*)$/, ' or $1')

/**
 * Why a compat layer makes the rule silent in this file, `''` when none does: the linter's own answer. `undefined` for a
 * path that is no file of code.
 */
function silentInFile(meta: RuleMeta, filePath: string): string | undefined {
  if (!hasJsExtension(filePath) || !existsSync(filePath)) return undefined
  const source = readFileSync(filePath, 'utf8')
  const { program } = parseSync(filePath, source, { sourceType: 'module', lang: getLang(getExtension(filePath)) })
  const layer = compatLayerOf(filePath, source)
  if (!isSilentInCompat(meta, layer, filePath, program)) return ''

  const start = `This file runs on \`@pyreon/${layer}-compat\``
  if (meta.aboutPackage) return `${start}, and the project does not depend on \`${meta.aboutPackage}\`, which the rule is about.`
  if (meta.about) return `${start} and does not import ${names(meta.about)} from Pyreon.`

  return `${start}, where what this rule reports is right.${meta.inNativeCompat ? ' None of its components is for `nativeCompat`.' : ''}`
}

/** The same for the files of a project that one layer runs. */
function silentInProject(meta: RuleMeta, filePath: string): string {
  const [layer, ...others] = projectLayers(filePath)
  if (!layer || others.length > 0) return ''

  const start = `This project runs its code on \`@pyreon/${layer}-compat\``
  const only = 'The rule checks only the files with `/** @jsxImportSource @pyreon/core */`'
  if (meta.about) return `${start}. ${only} and those that import ${names(meta.about)} from Pyreon.`
  if (meta.notInCompat?.includes(layer)) {
    return `${start}, where what this rule reports is right. ${only}${meta.inNativeCompat ? ' and the components for `nativeCompat`' : ''}.`
  }
  if (!meta.aboutPackage || isProjectDependency(filePath, meta.aboutPackage)) return ''

  return `${start} and does not depend on \`${meta.aboutPackage}\`. ${only}.`
}

/**
 * Explain whether `ruleId` will run, and if not, every reason why.
 *
 * Pure apart from what it reads of `filePath`: the file itself, the nearest
 * `package.json` and the Vite config. A folder stands for the files of its project.
 */
export function explainRuleState(
  ruleId: string,
  opts: { config: LintConfig; filePath?: string | undefined },
): RuleState {
  const normalized = ruleId.startsWith('pyreon/') ? ruleId : `pyreon/${ruleId}`
  const rule = allRules.find((r) => r.meta.id === normalized)

  if (!rule) {
    return {
      ruleId: normalized,
      found: false,
      suggestions: allRules
        .map((r) => r.meta.id)
        .filter((id) => isNear(id, normalized))
        .slice(0, 5),
      severity: null,
      willRun: false,
      reasons: [
        {
          code: 'unknown-rule',
          detail: `No rule with id \`${normalized}\`.`,
          fix: 'Run `pyreon-lint --list` for the authoritative set of rule ids.',
        },
      ],
      exemptPaths: [],
    }
  }

  const entry = opts.config.rules[rule.meta.id]
  const severity = severityOf(entry) ?? 'off'
  const options = optionsOf(entry)
  const exemptPaths = Array.isArray(options['exemptPaths'])
    ? (options['exemptPaths'] as string[])
    : []

  const reasons: OffReason[] = []

  if (severity === 'off') {
    reasons.push({
      code: 'severity-off',
      detail: 'The resolved config sets this rule to `off`.',
      fix: `Set \`"${rule.meta.id}": "${rule.meta.severity}"\` in .pyreonlintrc.json.`,
    })
  }

  // WHY it is off in a preset — reported even when the user has already
  // enabled it, because these explain the default rather than the current state.
  if (rule.meta.optIn && rule.meta.category === 'style') {
    reasons.push({
      code: 'opt-in',
      detail:
        'This is a readability (`style`) rule. Every base preset forces it off; only the `readable` layers turn it on.',
      fix: 'Add the readable layer: `"preset": ["recommended", "readable"]`, or enable this rule by id.',
    })
  } else if (rule.meta.optIn) {
    reasons.push({
      code: 'opt-in',
      detail:
        'This is an opt-in best-practice rule, so every standard preset forces it off.',
      fix: 'Select the `best-practices` preset, or enable this rule by id.',
    })
  }

  if (rule.meta.scope === 'monorepo') {
    reasons.push({
      code: 'monorepo-scope',
      detail:
        'This rule encodes the Pyreon repository itself (its layer order, its private internal packages, its `[Pyreon]` error prefix), so every preset a consumer selects forces it off.',
      fix: 'Enable it by id only if your project genuinely shares those conventions.',
    })
  }

  const inProject = opts.filePath ? projectReasons(rule, opts.filePath, opts.config.named?.includes(rule.meta.id) ?? false) : []

  return {
    ruleId: rule.meta.id,
    found: true,
    suggestions: [],
    severity,
    willRun: severity !== 'off' && inProject.length === 0,
    reasons: [...reasons, ...inProject],
    exemptPaths,
  }
}

/**
 * Render a `RuleState` for the terminal, in the shared CLI theme: header,
 * each reason as a finding (`! code · detail`, `fix:`), then the verdict
 * (`✓ WILL RUN` / `✗ WILL NOT RUN` / `✗ unknown rule`) as the last line.
 * `opts` renders for a given terminal (colour level, background, symbols,
 * width); anything left out is detected from stdout.
 */
export function formatRuleState(state: RuleState, opts: TermChoice = {}): string {
  const t = termFor(opts)
  const lines: string[] = [header(t, 'pyreon-lint --why-off', state.ruleId)]

  if (!state.found) {
    if (state.suggestions.length > 0) {
      lines.push('', '  Did you mean:')
      for (const s of state.suggestions) lines.push(`    ${s}`)
    }
    lines.push('', verdict(t, 'err', `unknown rule ${state.ruleId}`, ['run pyreon-lint --list for the full set']))
    return lines.join('\n')
  }

  if (state.reasons.length > 0) {
    for (const r of state.reasons) {
      lines.push('', ...finding(t, { severity: 'warning', source: r.code, message: r.detail, fix: r.fix }, { width: t.width }))
    }
  } else {
    lines.push('', `  ${t.ok(t.sym('ok'))} Nothing is suppressing it.`)
  }

  if (state.exemptPaths.length > 0) {
    lines.push('', `  ${t.info(t.sym('info'))} Configured exemptPaths (a file under any of these is skipped):`)
    for (const p of state.exemptPaths) lines.push(`      ${p}`)
  }

  lines.push(
    '',
    state.willRun
      ? verdict(t, 'ok', 'WILL RUN', [`severity: ${state.severity}`])
      : verdict(t, 'err', 'WILL NOT RUN', [`severity: ${state.severity}`, plural(state.reasons.length, 'reason')]),
  )

  return lines.join('\n')
}
