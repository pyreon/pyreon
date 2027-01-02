/**
 * @pyreon/cli — Developer tools for Pyreon
 *
 * Commands:
 *   pyreon check    — fast, file-scoped Pyreon/React anti-pattern scan with inline fixes
 *   pyreon add      — install @pyreon/* packages + print how to wire each one in
 *   pyreon new      — scaffold a new Pyreon project (delegates to create-zero / -multiplatform)
 *   pyreon mcp      — launch the Pyreon MCP server (delegates to @pyreon/mcp)
 *   pyreon atlas    — the Atlas component workbench (delegates to @pyreon/atlas)
 *   pyreon loom     — the Loom dependency observatory (delegates to @pyreon/loom)
 *   pyreon lathe    — the Lathe spec-to-client generator (delegates to @pyreon/lathe)
 *   pyreon doctor   — project-wide health audit (score + per-category bars + findings)
 *   pyreon doctor diagnose — explain one error message (argument or standard input)
 *   pyreon context  — generate .pyreon/context.json for AI tools
 *   pyreon info      — environment + installed @pyreon versions + version-skew check
 *   pyreon upgrade   — align all @pyreon/* dependencies to one version
 *   pyreon lint      — run @pyreon/lint (thin shell over the pyreon-lint CLI)
 */

import cliPkg from '../package.json' with { type: 'json' }
import { COMMANDS } from './command-names'
import { FAST_GATES, type GateName, SLOW_GATES } from './doctor/gate-names'
// Command handlers are lazy-imported in `main()` (below) so each loads only
// when its command runs — the bin stays a slim dispatcher and a new command
// never grows the main-entry bundle. (FAST_GATES/SLOW_GATES are kept static:
// tiny string arrays the synchronous usage/validation paths need.)
import type { DoctorOptions } from './doctor'

// Single-sourced from the orchestrator so the CLI's valid-gate set can
// NEVER drift from the gates that actually run. (Previously a hand-kept
// duplicate list — it had silently dropped `check-dedup`, so a gate that
// ran by default was rejected by `--only`/`--skip`.)
const VALID_GATES: GateName[] = [...FAST_GATES, ...SLOW_GATES]

/**
 * A usage error on stderr in the shared theme: `✗ pyreon · problem`, then
 * `fix:`. Loaded lazily so `pyreon --version` stays a bare import.
 */
async function usageError(message: string, fix: string): Promise<never> {
  const { createTerm, finding } = await import('@pyreon/ansi')
  const t = createTerm({ isTTY: Boolean(process.stderr.isTTY) })
  console.error(finding(t, { severity: 'error', source: 'pyreon', message, fix }, { indent: 0, width: t.width }).join('\n'))
  return exit(1)
}

/**
 * End the process with `code` once stdout and stderr have flushed. Never a
 * bare `process.exit` after printing: on a pipe it drops what is still
 * queued, which cut `pyreon doctor --ci --json | jq` off at 64 KiB (#4799).
 */
async function exit(code: number): Promise<never> {
  const { exitAfterFlush } = await import('@pyreon/ansi')
  return exitAfterFlush(code)
}

// The argv of the run in progress; set by `runPyreonCli`.
let args: string[] = []
let command: string | undefined

function printUsage(): void {
  console.log(`
  pyreon <command> [options]

  Commands:
    plain [paths] [--write] [--json] [--include-tests]
                                     Plain-Mode readiness report (per-file convertibility + declined-shape
                                     histogram); --write applies the classic → plain codemod in place.
                                     Test files are skipped unless --include-tests
    check [paths] [--fix] [--json|--gha]
                                     Fast Pyreon/React anti-pattern scan (compiler detectors) with
                                     inline fixes. No paths → git-changed files. Exits non-zero on findings.
                                     --gha prints GitHub Actions annotations
    add <pkg...> [--dry-run] [--json] Install @pyreon/* packages (PM auto-detected) + print how to wire each in
    new [name] [--native]            Scaffold a new Pyreon project (create-zero, or -multiplatform with --native)
    mcp [args]                       Launch the Pyreon MCP server (delegates to @pyreon/mcp; prefers project-local)
    atlas [args]                     Component workbench (delegates to @pyreon/atlas): init detects this
                                     workspace's packages and writes pyreon.config.ts, scan derives a verified
                                     catalog (no story files — it reads your components), verify <Component>
                                     re-checks one component and names WHICH check failed, dev serves the
                                     workbench, build emits a static site, verify-browser runs Chromium checks
    loom [args]                      Dependency observatory (delegates to @pyreon/loom): scan analyzes the
                                     workspace fabric with a red-exit CI contract, dev serves the observatory
                                     UI, build prerenders it to a static site
    lathe [args]                     Spec-to-client generator (delegates to @pyreon/lathe): generate emits
                                     schemas/endpoints/queries from OpenAPI, check fails on stale output
    doctor [options]                 Project-wide health audit with 0-100 score.
                                     Runs ${FAST_GATES.length} fast gates by default; --full enables ${SLOW_GATES.length} slow gates.
    doctor diagnose [message] [--json]
                                     Cause and fix of one Pyreon error message; without a message it reads
                                     standard input. Exits 1 when the message is not known
    context [--out <path>]           Generate .pyreon/context.json for AI tools
    info [--json]                    Environment + installed @pyreon versions + skew check
    upgrade [--to <v>] [--write]     Align all @pyreon/* deps to one version (--exact pins; dry-run default)
    lint [paths] [--fix] [--watch]   Run @pyreon/lint (forwards all pyreon-lint flags: --preset/--format/--lsp/…)

  doctor options:
    --fix                            Auto-fix what we can (lint + react-patterns).
    --full                           Include slow gates (audit-types, bundle-budgets).
    --only <gates>                   Run ONLY these gates (comma-separated).
    --skip <gates>                   Skip these gates (comma-separated).
    --format text|json|gha           Output format (default: text).
    --json                           Shortcut for --format json.
    --gha                            Shortcut for --format gha (GitHub Actions annotations).
    --ci                             Exit non-zero on error findings only.
    --audit-min-risk high|medium|low Minimum risk for test-env audit (default: medium).
    --roots <globs>                  Scan roots for file gates (comma-separated globs,
                                     relative to cwd). Default: the workspace's own
                                     package.json workspaces / pnpm-workspace.yaml globs.

  doctor gates:
    Fast: ${FAST_GATES.join(', ')}
    Slow: ${SLOW_GATES.join(', ')} (require --full)

  Options:
    --help                           Show this help message
    --version                        Show version
`)
}

/**
 * Run a long command with the shared Ctrl-C contract: on SIGINT print
 * `! interrupted · <command> · <elapsed>` to stderr and exit 130.
 */
async function interruptible<T>(name: string, run: () => Promise<T>): Promise<T> {
  const { createTerm, formatElapsed, interrupted, onInterrupt } = await import('@pyreon/ansi')
  const started = performance.now()
  const dispose = onInterrupt(() =>
    interrupted(createTerm({ isTTY: Boolean(process.stderr.isTTY) }), [name, formatElapsed(performance.now() - started)]),
  )
  try {
    return await run()
  } finally {
    dispose()
  }
}

const parseGateList = async (raw: string | undefined): Promise<GateName[] | undefined> => {
  if (!raw) return undefined
  const names = raw.split(',').map((s) => s.trim()).filter(Boolean)
  const invalid = names.filter((n) => !VALID_GATES.includes(n as GateName))
  if (invalid.length > 0) {
    return usageError(`Unknown gate(s): ${invalid.join(', ')}.`, `use one of ${VALID_GATES.join(', ')}`)
  }

  return names as GateName[]
}

const getFlagValue = (flag: string): string | undefined => {
  const idx = args.indexOf(flag)
  if (idx < 0) return undefined
  return args[idx + 1]
}

const parseFormat = async (raw: string | undefined): Promise<DoctorOptions['format']> => {
  if (!raw) return undefined
  if (raw === 'text' || raw === 'json' || raw === 'gha') return raw
  return usageError(`--format must be text|json|gha, got '${raw}'`, 'pass --format text, --format json or --format gha')
}

const parseMinRisk = async (raw: string | undefined): Promise<DoctorOptions['auditMinRisk']> => {
  if (!raw) return undefined
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw
  return usageError(`--audit-min-risk must be high|medium|low, got '${raw}'`, 'pass --audit-min-risk high, medium or low')
}

/** `pyreon doctor` flags; the value-taking ones consume the next argument. */
const DOCTOR_BOOLEAN_FLAGS = new Set(['--fix', '--json', '--gha', '--ci', '--full'])
const DOCTOR_VALUE_FLAGS = new Set(['--format', '--only', '--skip', '--roots', '--audit-min-risk'])

/**
 * The gate a flag-shaped selector meant: the legacy `--check-<x>` /
 * `--audit-tests` flags (removed in 0.54) and the `--check-dedup` /
 * `--check-pyreon-patterns` spellings older docs taught all name a gate.
 */
const gateForFlag = (a: string): GateName | undefined => {
  const bare = a.replace(/^--/, '')
  const stripped = bare.replace(/^check-/, '')
  return [bare, stripped, `${stripped}-audit`].find((g): g is GateName => VALID_GATES.includes(g as GateName))
}

/** The fix for one rejected argument: its replacement when it names a gate or joins a value with `=`. */
const doctorFlagHint = (a: string): string => {
  const gate = gateForFlag(a)
  if (gate !== undefined) return `${a} is not a flag; select that gate with --only ${gate}`
  const joined = /^(--[a-z-]+)=(.*)$/.exec(a)
  if (joined && DOCTOR_VALUE_FLAGS.has(joined[1] as string)) {
    return `pass the value as a separate argument: ${joined[1]} ${joined[2]}`
  }

  return 'run `pyreon doctor --help` for the flags; select gates with --only <gate>[,<gate>] (e.g. --only islands-audit)'
}

/**
 * Fail on an unknown `pyreon doctor` argument. Ignoring it is worse than it
 * looks: a typo'd or removed selector (`--check-ssg`) would silently widen the
 * run to EVERY gate, so a CI script fails on gates it never opted into.
 */
const rejectUnknownDoctorFlags = async (): Promise<void> => {
  for (let i = 1; i < args.length; i++) {
    const a = args[i] as string
    if (DOCTOR_VALUE_FLAGS.has(a)) {
      i++
      continue
    }
    if (DOCTOR_BOOLEAN_FLAGS.has(a)) continue
    await usageError(`pyreon doctor: unknown argument '${a}'.`, doctorFlagHint(a))
  }
}

/**
 * Run the `pyreon` CLI for `argv` (without the node and script paths).
 *
 * Called by `bin/pyreon.js`, and by this module when Bun runs the source file
 * directly. Never on import: `zero doctor` imports `doctor` from this entry,
 * and a self-running entry ran the whole CLI a second time with zero's argv
 * (two reports, two JSON documents on one stdout, and an exit that cut the
 * second one off).
 */
export async function runPyreonCli(argv: readonly string[]): Promise<void> {
  args = [...argv]
  command = args[0]
  try {
    await dispatch()
  } catch (err) {
    console.error(err)
    await exit(1)
  }
}

/** `pyreon doctor diagnose [message] [--json]`, with `rest` behind `diagnose`. */
async function runDiagnose(rest: readonly string[]): Promise<never> {
  const unknown = rest.find((a) => /^--?[a-z][a-z-]*$/.test(a) && a !== '--json')
  if (unknown !== undefined) {
    return usageError(`pyreon doctor diagnose: unknown argument '${unknown}'.`, 'pass the message in quotes; the only flag is --json')
  }
  const { diagnose, readStdin } = await import('./diagnose')
  const typed = rest.filter((a) => a !== '--json').join(' ')
  const message = typed || process.stdin.isTTY ? typed : await readStdin()
  if (message.trim() === '') {
    return usageError('pyreon doctor diagnose: no error message.', 'pass it in quotes, or pipe a log in: my-app 2>&1 | pyreon doctor diagnose')
  }

  return exit(await diagnose(message, { json: rest.includes('--json') }))
}

async function dispatch(): Promise<void> {
  if (!command || command === '--help' || command === '-h') {
    printUsage()
    return
  }

  if (command === '--version' || command === '-v') {
    console.log(cliPkg.version)
    return
  }

  if (!COMMANDS.includes(command)) {
    printUsage()
    await usageError(`Unknown command: ${command}`, 'run pyreon --help for the list of commands')
  }

  if (command === 'info') {
    const { info } = await import('./info')
    info({ cwd: process.cwd(), json: args.includes('--json') })
    return
  }

  if (command === 'upgrade') {
    const { upgrade } = await import('./upgrade')
    const exitCode = upgrade({
      cwd: process.cwd(),
      to: getFlagValue('--to'),
      exact: args.includes('--exact'),
      write: args.includes('--write'),
      json: args.includes('--json'),
    })
    if (exitCode > 0) await exit(exitCode)

    return
  }

  if (command === 'check') {
    const { check } = await import('./check')
    const paths = args.slice(1).filter((a) => !a.startsWith('-'))
    const exitCode = await interruptible('pyreon check', () => check({
      paths,
      cwd: process.cwd(),
      json: args.includes('--json'),
      fix: args.includes('--fix'),
      gha: args.includes('--gha'),
    }))
    await exit(exitCode)
  }

  if (command === 'plain') {
    const { plain } = await import('./plain')
    const paths = args.slice(1).filter((a) => !a.startsWith('-'))
    const exitCode = await interruptible('pyreon plain', () => plain({
      paths,
      cwd: process.cwd(),
      json: args.includes('--json'),
      write: args.includes('--write'),
      includeTests: args.includes('--include-tests'),
    }))
    await exit(exitCode)
  }

  if (command === 'add') {
    const { add } = await import('./add')
    const packages = args.slice(1).filter((a) => !a.startsWith('-'))
    const exitCode = add({
      packages,
      cwd: process.cwd(),
      dryRun: args.includes('--dry-run'),
      json: args.includes('--json'),
    })
    await exit(exitCode)
  }

  if (command === 'new') {
    const { runNew } = await import('./new')
    // Everything after `new` passes through to the scaffolder, except our own
    // flags (`--native` picks the multiplatform scaffolder; `--dry-run` prints
    // the command instead of running it).
    const passthrough = args.slice(1).filter((a) => a !== '--native' && a !== '--dry-run')
    const exitCode = runNew({
      args: passthrough,
      native: args.includes('--native'),
      dryRun: args.includes('--dry-run'),
    })
    await exit(exitCode)
  }

  if (command === 'mcp') {
    const { runMcp } = await import('./mcp')
    // Everything after `mcp` passes through to the server, except our own
    // `--dry-run` (which prints the npx command instead of launching).
    const passthrough = args.slice(1).filter((a) => a !== '--dry-run')
    const exitCode = runMcp({
      args: passthrough,
      dryRun: args.includes('--dry-run'),
    })
    await exit(exitCode)
  }

  if (command === 'atlas') {
    const { runAtlas } = await import('./atlas')
    // Everything after `atlas` passes through to the workbench CLI, except
    // our own `--dry-run` (which prints the npx command instead of running).
    const passthrough = args.slice(1).filter((a) => a !== '--dry-run')
    const exitCode = runAtlas({
      args: passthrough,
      dryRun: args.includes('--dry-run'),
    })
    await exit(exitCode)
  }

  if (command === 'loom') {
    const { runLoom } = await import('./loom')
    const passthrough = args.slice(1).filter((a) => a !== '--dry-run')
    const exitCode = runLoom({
      args: passthrough,
      dryRun: args.includes('--dry-run'),
    })
    await exit(exitCode)
  }

  if (command === 'lathe') {
    const { runLathe } = await import('./lathe')
    const passthrough = args.slice(1).filter((a) => a !== '--dry-run')
    const exitCode = runLathe({
      args: passthrough,
      dryRun: args.includes('--dry-run'),
    })
    await exit(exitCode)
  }

  if (command === 'lint') {
    // Thin shell over @pyreon/lint's CLI — ONE implementation, shared with the
    // `pyreon-lint` bin. Forward every flag after `lint` verbatim (--fix,
    // --preset, --format, --watch, --lsp, paths, …). `runCli` returns null for
    // the long-running --watch/--lsp modes (keep the process alive).
    const { runCli } = await import('@pyreon/lint')
    const code = await runCli(args.slice(1))
    if (code !== null) await exit(code)

    return
  }

  if (command === 'doctor') {
    if (args.includes('--help') || args.includes('-h')) {
      printUsage()
      return
    }
    if (args[1] === 'diagnose') await runDiagnose(args.slice(2))
    await rejectUnknownDoctorFlags()
    const { doctor } = await import('./doctor')
    const format = args.includes('--gha')
      ? 'gha'
      : ((await parseFormat(getFlagValue('--format'))) ?? (args.includes('--json') ? 'json' : 'text'))

    const options: DoctorOptions = {
      fix: args.includes('--fix'),
      ci: args.includes('--ci'),
      cwd: process.cwd(),
      format,
      full: args.includes('--full'),
      only: await parseGateList(getFlagValue('--only')),
      skip: await parseGateList(getFlagValue('--skip')),
      roots: getFlagValue('--roots')
        ?.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      auditMinRisk: await parseMinRisk(getFlagValue('--audit-min-risk')),
    }
    const exitCode = await interruptible('pyreon doctor', () => doctor(options))
    if (options.ci && exitCode > 0) {
      await exit(1)
    }

    return
  }

  if (command === 'context') {
    const { generateContext } = await import('./context')
    const outIdx = args.indexOf('--out')
    const outPath = outIdx >= 0 ? args[outIdx + 1] : undefined
    await generateContext({ cwd: process.cwd(), outPath })
  }
}


// Library API — the programmatic surface (unchanged baseline). CLI-only
// command handlers (info/upgrade/…) are intentionally NOT re-exported here:
// keeping them out of the main entry's static graph means a new command is a
// lazy-loaded chunk, never main-entry bundle weight. They're reachable via
// their own module path for tests, and could get a `/info` subpath export if
// programmatic access is ever needed.
export type { ContextOptions, ProjectContext } from './context'
export { generateContext } from './context'
export type { DoctorOptions, DoctorReport, GateName } from './doctor'
export { doctor } from './doctor'
