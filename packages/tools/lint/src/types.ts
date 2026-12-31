import type { CompatLayer } from './utils/compat-layer'
import type { FileRole } from './utils/file-roles'
// ── Severity & Diagnostics ──────────────────────────────────────────────────

export type Severity = 'error' | 'warn' | 'info' | 'off'

/** A file surface a rule can be ABOUT. See {@link RuleMeta.scanTarget}. */
export type ScanTarget = 'source' | 'test' | 'packageConfig'

export interface SourceLocation {
  line: number
  column: number
}

export interface Span {
  start: number
  end: number
}

export interface Fix {
  span: Span
  replacement: string
}

/**
 * What a rule attaches to a diagnostic to make it auto-fixable.
 *
 * A single edit for the common case, or an ARRAY when one fix needs edits in
 * more than one place — the dominant example being "replace this expression
 * AND add the import it now needs". With only a single span expressible, rules
 * like `prefer-isserver` could not offer a fix at all, which is a large part of
 * why the fixable ratio is low.
 *
 * Edits within one `RuleFix` must not overlap each other; overlapping edits
 * ACROSS diagnostics are detected and deferred by `applyFixes`.
 */
export type RuleFix = Fix | readonly Fix[]

export interface Diagnostic {
  ruleId: string
  severity: Severity
  message: string
  span: Span
  loc: SourceLocation
  fix?: RuleFix | undefined
}

// ── Rule Metadata ───────────────────────────────────────────────────────────

export type RuleCategory =
  | 'reactivity'
  | 'jsx'
  | 'lifecycle'
  | 'performance'
  | 'ssr'
  | 'architecture'
  | 'store'
  | 'form'
  | 'styling'
  | 'hooks'
  | 'accessibility'
  | 'router'
  | 'ssg'
  | 'security'
  // Best-practice categories. Rules in these default to `severity: 'off'`
  // (opt-in) and library-scoped ones auto-activate only when the project
  // depends on the library (see `utils/project-deps`).
  | 'frontend'
  | 'query'
  | 'rx'
  | 'i18n'
  | 'storage'
  | 'http'
  // Role-aware tiers. These are about WHERE a file runs and WHICH platforms it
  // must survive — orthogonal to the framework-semantic categories above.
  | 'backend'
  | 'isomorphic'
  | 'web-perf'
  | 'portable'
  | 'js'
  // How code READS — blank-line structure, component sections, JSX depth,
  // ternary shape. Opt-in (`meta.optIn`), turned on by the `readable` /
  // `readable-strict` presets. A preference, never a correctness claim.
  | 'style'

/**
 * The top-level bucket a rule belongs to — the axis `RuleCategory` does not
 * capture: **what knowledge does this rule require, and does it ship?**
 *
 *  - `pyreon`   framework semantics; nothing outside Pyreon can know these.
 *  - `a11y`     accessibility, standard markup plus Pyreon's own surfaces.
 *  - `security` shapes that are exploitable, not merely untidy.
 *  - `pkg`      per-library, self-activating on a declared dependency.
 *  - `internal` encodes THIS repository; never enabled by a shipped preset.
 *
 * Categories live underneath, so a query rule is `group: 'pkg'`,
 * `category: 'query'`. There is deliberately no `js` / `ts` group: those are
 * for general JS/TS correctness rules, of which this package has none yet, and
 * an empty group would advertise coverage that does not exist.
 */
export type RuleGroup =
  | 'pyreon'
  | 'a11y'
  | 'security'
  | 'pkg'
  | 'internal'
  | 'js'
  | 'backend'
  | 'isomorphic'
  | 'web-perf'
  | 'portable'
  | 'style'

/**
 * Declared type of an option slot. Minimal on purpose — sufficient for
 * the exemption patterns we actually use. Extend when a rule needs more.
 */
export type OptionType = 'string' | 'string[]' | 'number' | 'boolean'

/**
 * Schema for a rule's options bag — keys are option names, values are
 * their declared types. Unknown keys in user config emit a warning;
 * wrong-typed values disable the rule and emit an error. Rules with no
 * schema accept any options (no validation).
 */
export type RuleOptionsSchema = Record<string, OptionType>

export interface RuleMeta {
  id: string
  category: RuleCategory
  description: string
  severity: Severity
  fixable: boolean
  /**
   * Declared options shape. Validated once when a config enables the rule;
   * bad options either get reported (unknown key → warn, wrong type →
   * error + rule disabled for that run).
   */
  schema?: RuleOptionsSchema
  /**
   * Also run this rule on the COMPILED form of a Plain Mode file. Plain code
   * (`let x = state(0)`, `x = 1`) has none of the classic signal syntax a
   * reactivity rule matches (`signal(…)`, `x.set(…)`), so without this every
   * such rule silently stops protecting a plain file. The runner lowers the
   * file with the plain pre-pass (line-preserving) and maps each diagnostic
   * back to its source line; autofixes are dropped for those diagnostics.
   * Opt in only when the rule's finding still means the same thing for the
   * plain author — never for a rule Plain Mode's semantics already fix.
   */
  plainLowered?: boolean
  /**
   * Opt-in best-practice rule. When `true`, the standard presets
   * (`recommended` / `strict` / `app` / `lib`) force this rule OFF so
   * it never adds noise or a score penalty unless the user wants it.
   * The `best-practices` preset enables it at `meta.severity`. Explicit
   * per-rule config in `.pyreonlintrc.json` always overrides both.
   *
   * Library-scoped opt-in rules ALSO self-gate on the project's
   * declared dependencies (see `utils/project-deps:isProjectDependency`)
   * so even when enabled they stay silent in projects that don't use
   * the library.
   */
  optIn?: boolean
  /**
   * Who the rule is FOR.
   *
   * `'framework'` (the default) — a rule about Pyreon itself, valid in any
   * consumer project.
   *
   * `'monorepo'` — a rule that encodes THIS repository's conventions: its
   * layer order, its private internal packages (`@pyreon/vitest-config`,
   * `@pyreon/test-utils`), its `[Pyreon]` error prefix. These are valuable
   * here and meaningless in a user's app, so every SHIPPED preset forces them
   * off and this repo re-enables them by id in its own `.pyreonlintrc.json` —
   * which makes the dependency visible in config instead of hidden inside a
   * preset that a consumer also selects.
   *
   * The split is drawn by measurement, not taste: these are exactly the rules
   * whose source hardcodes an `@pyreon/*` specifier or a `packages/<layer>/`
   * path. `dev-guard-warnings` hardcodes neither and is therefore a genuine
   * library-author rule, so it stays in the shipped presets.
   */
  scope?: 'framework' | 'monorepo'
  /**
   * Which FILES this rule is about.
   *
   * Health gates scan a package's shipped source: `src/**` minus tests,
   * fixtures and `.d.ts`. That surface is right for almost every rule, and the
   * exclusions exist for a reason — detector fixtures deliberately contain
   * anti-patterns, so scoring them would produce a false grade.
   *
   * But a rule whose SUBJECT is a test file, or a package-root config, can
   * then never fire in the gate that runs it. Two shipped rules were in
   * exactly that state: `no-query-selector-cast-in-test` (2,159 test files in
   * the repo, none in scope) and `vitest-config-uses-shared` (115 configs,
   * none in scope). Both were configured at `error` and both were structurally
   * incapable of reporting anything.
   *
   * Declaring the target lets a gate collect the files a rule actually needs,
   * instead of the rule silently depending on a scan policy it cannot see.
   *
   * - `source` (default) — shipped `src/**`, tests and fixtures excluded.
   * - `test`  — `*.test.*` / `*.spec.*` and files under `tests/`. Fixtures
   *   stay excluded: they hold anti-patterns on purpose.
   * - `packageConfig` — per-package root config (`vitest.config.ts`, …).
   *
   * A LIST when a rule is genuinely about more than one surface. That is not a
   * convenience: `no-require-in-esm` is about every file in a `"type":
   * "module"` package, and a `.test.ts` there fails under real Node exactly as
   * `src/` does — 47 such calls were sitting in this repo's own test files,
   * invisible because the rule declared no target and therefore got the
   * `source` default. Forcing a single value would have meant choosing WHICH
   * half of a rule's subject to enforce.
   */
  scanTarget?: ScanTarget | readonly ScanTarget[]
  /**
   * Which FILE ROLES this rule applies to — server, client, both.
   *
   * Gated by the RUNNER, not by each rule. `exemptPaths` was opt-in per rule
   * and 55 of 102 silently ignored it; a role gate implemented rule-by-rule
   * would repeat that exactly. Absent means "every role", which is what every
   * pre-existing rule wants.
   *
   * A `shared` file matches a rule targeting `server` OR `client`: it runs in
   * both, so it must satisfy both.
   */
  appliesTo?: readonly FileRole[]
  /**
   * The compat layers in whose files the rule's advice is wrong. `className` is
   * how React names the attribute, and `@pyreon/react-compat` reads it, so
   * `no-classname` names `react` here. Gated by the runner, like `appliesTo`:
   * a file of a layer is one that `compatLayerOf` says it is, so a file written
   * for Pyreon in the same project is still checked. A rule that the config
   * sets by its id is on all the same (`LintConfig.named`).
   */
  notInCompat?: readonly CompatLayer[]
  /**
   * With `notInCompat`: the rule is about a component, so in a file of those
   * layers it is still about the ones that `nativeCompat` gets. The rule asks
   * `nativeComponents` which those are.
   */
  inNativeCompat?: boolean
  /**
   * The exports of Pyreon that the rule is about, when it knows them by their
   * names: `effect`, `For`, `useForm`. In a file of a compat layer the packages
   * of its framework have the same names, so there the rule runs only when the
   * file imports one of these from a package of Pyreon. In a Pyreon app the
   * name is enough.
   */
  about?: readonly string[]
  /**
   * The same for a rule about what one package of Pyreon made, where the file
   * with the fault does not import it: `useCartStore()` comes from
   * `./stores/cart`. In a file of a compat layer the rule runs only when the
   * project depends on the package.
   */
  aboutPackage?: string
  /**
   * The package this rule is ABOUT. When set, the rule self-suppresses in a
   * project that does not declare that dependency — a project with no
   * `@pyreon/query` never sees query rules, even with the rule enabled.
   *
   * The gate itself lives in the rule body (`isProjectDependency(...)`); this
   * field DECLARES it so tooling can explain it. Without the declaration the
   * gate is invisible: `--why-off` could only say "the rule ran and reported
   * nothing", which is indistinguishable from "your code is clean".
   *
   * `rule-registry.test.ts` asserts the declaration matches the gate the rule
   * source actually performs, so the two cannot drift.
   */
  requiresDependency?: string
  /**
   * Skip files that declare themselves generated (`@generated`, `GENERATED by`,
   * `do not edit` in their first three lines). Nobody edits such a file by
   * hand, so a finding about how it READS can never be acted on. Gated by the
   * runner, like `appliesTo`. Set on every `style` rule.
   */
  skipGenerated?: boolean
}

// ── Rule Options ────────────────────────────────────────────────────────────
//
// Rules can be configured with an options object in addition to severity.
// This lets users opt files out of a rule without hardcoding paths in the
// rule source (which would ship to every consuming project).
//
// Convention: rules that support path-based exemption read
// `options.exemptPaths: string[]` — each entry is a substring matched
// against the file path. See `utils/exempt-paths.ts` for the helper.

export type RuleOptions = Record<string, unknown>

// ── Rule Context & Visitor ──────────────────────────────────────────────────

/** A source comment, as `oxc-parser` reports it. `value` excludes the delimiters. */
export interface SourceComment {
  type: 'Line' | 'Block'
  value: string
  start: number
  end: number
}

export interface RuleContext {
  report(diagnostic: Omit<Diagnostic, 'ruleId' | 'severity' | 'loc'>): void
  getSourceText(): string
  /**
   * Every comment in the file, sorted by `start`. Comments are not AST nodes,
   * so a rule that reasons about what sits BETWEEN two statements (the blank-line
   * rules) needs them from here rather than from the visitor.
   */
  getComments(): readonly SourceComment[]
  getFilePath(): string
  /** Options passed via config (tuple form: `[severity, options]`). */
  getOptions(): RuleOptions
  /** Does the config set this rule by its id ({@link LintConfig.named})? */
  isNamed(): boolean
}

/**
 * Visitor callback. oxc's walker only passes the current node — it does NOT
 * pass `parent`. Rules that need parent context must track it via
 * enter/exit depth counters or pre-mark child nodes via WeakSet on the way
 * in. An earlier `parent?: any` signature here was a false promise that
 * silently disabled `parent.type === '…'` checks across multiple rules.
 */
export type VisitorCallback = (node: any) => void

export interface VisitorCallbacks {
  [nodeType: string]: VisitorCallback
}

// ── Rule Definition ─────────────────────────────────────────────────────────

export interface Rule {
  meta: RuleMeta
  create(context: RuleContext): VisitorCallbacks
}

// ── Configuration ───────────────────────────────────────────────────────────

/**
 * A rule entry is either a bare severity (`"error"`, `"warn"`, `"info"`,
 * `"off"`) or a tuple `[severity, options]`. The tuple form lets consumers
 * pass per-rule options without a bespoke API per rule.
 *
 *   "pyreon/no-window-in-ssr": "error"
 *   "pyreon/no-window-in-ssr": ["error", { "exemptPaths": ["packages/core/runtime-dom/"] }]
 */
export type RuleEntry = Severity | readonly [Severity, RuleOptions]

export interface LintConfig {
  rules: Record<string, RuleEntry>
  /**
   * The ids that the config file or the command line sets one by one, not
   * through a preset or a group. What somebody writes there wins over
   * {@link RuleMeta.notInCompat}, {@link RuleMeta.about} and {@link RuleMeta.aboutPackage}.
   */
  named?: readonly string[] | undefined
  /** See {@link LintConfigFile.settings}. */
  settings?: RuleOptions | undefined
  include?: string[] | undefined
  exclude?: string[] | undefined
}

export interface LintConfigFile {
  /**
   * One preset, or a list applied LEFT TO RIGHT: `["recommended", "readable"]`.
   * Base presets (`recommended`, `strict`, `app`, `lib`, `best-practices`) set
   * every rule; layer presets (`readable`, `readable-strict`) set only their own
   * rules, so they never undo the base. A list with no base preset starts from
   * `recommended`.
   */
  preset?: PresetName | readonly PresetName[] | undefined
  /**
   * Severity for a whole GROUP, in one line — `{ "a11y": "off" }` silences
   * every accessibility rule without listing 15 ids.
   *
   * Applied AFTER the preset and BEFORE per-rule entries, so an explicit rule
   * always wins over its group. `internal` can be turned on this way too,
   * which is how the Pyreon repo could opt into its own rules wholesale
   * instead of by id.
   */
  groups?: Partial<Record<RuleGroup, Severity>> | undefined
  /**
   * Options shared by every rule that DECLARES them.
   *
   * Some options are a property of the project, not of one rule:
   * `portablePaths` names the directories whose source must survive three
   * targets, and FIVE rules need that same answer. Repeating it per rule makes
   * the config a hand-maintained subset of the registry — add a sixth portable
   * rule and it is silently inert in every project that listed the other five,
   * which is this repo's most-repeated bug class.
   *
   * A key here is seeded into a rule's options only when that rule's
   * `meta.schema` declares it, so this can never spray an option onto a rule
   * that would reject it. Per-rule options always win, so a project can widen
   * the shared answer and then narrow it for one rule.
   *
   *   { "settings": { "portablePaths": ["src/"] } }
   */
  settings?: RuleOptions | undefined
  rules?: Record<string, RuleEntry> | undefined
  include?: string[] | undefined
  exclude?: string[] | undefined
}

export type PresetName =
  | 'recommended'
  | 'strict'
  | 'app'
  | 'lib'
  | 'best-practices'
  | 'readable'
  | 'readable-strict'

// ── Results ─────────────────────────────────────────────────────────────────

export interface LintFileResult {
  filePath: string
  /** What is still wrong with the file (after `--fix`, what the fix left). */
  diagnostics: Diagnostic[]
  /**
   * `--fix` only: the diagnostics whose fix was written to disk. They are no
   * longer in `diagnostics` and not counted in the totals, but a caller that
   * reports a fix run must list them — a fix that changes code without saying
   * so is a silent edit. A fixable diagnostic whose fix was deferred (it
   * overlapped another fix) stays in `diagnostics`.
   */
  fixed?: Diagnostic[] | undefined
  fixedSource?: string | undefined
}

/**
 * Config-level diagnostic — emitted by `validateRuleOptions` when a rule's
 * configured options don't match its declared `schema`. Not tied to a
 * source file; lives on `LintResult.configDiagnostics` so programmatic
 * consumers (CI, LSP, JSON reporters) surface them alongside file diags.
 */
export interface ConfigDiagnostic {
  ruleId: string
  severity: 'error' | 'warn'
  message: string
}

export interface LintResult {
  files: LintFileResult[]
  totalErrors: number
  totalWarnings: number
  totalInfos: number
  /** Config-level diagnostics (malformed rule options, etc.). */
  configDiagnostics: ConfigDiagnostic[]
  /**
   * The folders with code that the run left out because their name says build
   * output, like `lib/`, relative to the working directory. Pass one as a path
   * to lint it.
   */
  skipped?: string[] | undefined
}

// ── Lint Options ────────────────────────────────────────────────────────────

export interface LintOptions {
  paths: string[]
  /** Overrides the config file's `preset`. A list composes left to right. */
  preset?: PresetName | readonly PresetName[] | undefined
  fix?: boolean | undefined
  quiet?: boolean | undefined
  ruleOverrides?: Record<string, Severity> | undefined
  /**
   * Per-rule options overrides — typically populated from the
   * `--rule-options id='{json}'` CLI flag. Merged on top of any
   * options coming from the config file's tuple form.
   */
  ruleOptionsOverrides?: Record<string, RuleOptions> | undefined
  config?: string | undefined
  ignore?: string | undefined
}

// ── Import Info ─────────────────────────────────────────────────────────────

export interface ImportInfo {
  source: string
  specifiers: Array<{ imported: string; local: string }>
  isDefault: boolean
  isNamespace: boolean
}
