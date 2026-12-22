#!/usr/bin/env bun
/**
 * check-budgets-pr — the three size gates of CI's `Build` job, run locally in
 * pull-request mode.
 *
 * A pull request is judged in PR mode: each bundle, minimal import and zero
 * route is compared with the same entry on the commit the change is based on,
 * and fails when it grew by more than the per-PR allowance, when it ends over a
 * ceiling the change added to or lowered, or when it has no ceiling (see
 * `size-budget-policy.ts`). A plain local `bun run check-bundle-budgets` runs in
 * local mode instead, which only reports ceilings, so a change can pass locally
 * and still fail CI. This script runs CI's steps:
 *
 *   1. `Prepare size base`: `scripts/size-base.ts --ref=<base> --out=<f> --dir=<d>`
 *      with `PYREON_SIZE_MODE=pr` and `PYREON_SIZE_BASE=<f>` for the next steps;
 *   2. `Check Bundle Budgets`, `Check Import Budgets`, `Check Route Budgets`
 *      (the three `check-*-budgets` scripts, no flags, judged through that env).
 *
 * Structure. Every decision is made by `planRun` (refuse or run, which steps,
 * their commands, env and spawn options) and carried out by `execute`; both are
 * exported and tested. `main` only gathers git facts, creates the scratch
 * directory, and passes the real runner in.
 *
 * Every step always runs. A change can alter a verdict without moving a single
 * byte (a lowered ceiling, a new import scenario, a change to the measuring
 * code), so "nothing to judge" cannot be decided from the changed paths. The
 * one skip is the one CI makes: `size-base.ts` does not rebuild the base when
 * no changed path can move a built size, and reads the base's ceilings anyway.
 *
 * Differences from CI, all on purpose:
 *
 * - The base is `git merge-base HEAD origin/main`, the commit this branch
 *   forked from. CI uses the first parent of its merge ref (the tip of main).
 *   When main changed the same entry since the fork point, the two verdicts
 *   can differ; merge main into the branch first to judge what CI will.
 * - CI's route check reads the sizes its `Verify Modes` step recorded
 *   (`PYREON_SIZE_ROUTES_OUT`). Here that variable is removed, so
 *   `check-route-budgets.ts` builds the same size-judged cells itself.
 * - The head's `lib/` is brought up to date first (`scripts/bootstrap.ts`,
 *   incremental): CI measures freshly built `lib/` trees, and a stale one
 *   measures low.
 * - It refuses to run with uncommitted changes in the repository's tracked
 *   directories: it judges HEAD, and those changes would not be measured.
 *   Untracked paths in a top-level directory that git does not track at all
 *   cannot be read by any gate and are only listed.
 *
 * Run after committing, before pushing:
 *
 *   bun run check-budgets-pr [--scratch=<dir>] [--verbose]
 *
 * `--scratch` is the parent of the scratch directory (default: the OS temp
 * directory). The base worktree there is about 2 GB while it exists; it is
 * removed on every exit path (`remove-on-exit.ts`). Each step runs in its own
 * process group. On SIGINT, SIGTERM or SIGHUP the group is stopped first (the
 * signal, repeated, then SIGKILL after 2.5 s), then the base worktree and the
 * scratch directory are removed, then the process exits with 128 + the signal
 * number: well inside the 5 s a supervisor such as the heavy wrapper allows
 * between TERM and KILL.
 */

import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { isModuleEntry } from './is-entry'
import { removeOnExit } from './remove-on-exit'
import { movesLibSizes, movesRouteSizes } from './size-budget-policy'

const REPO_ROOT = resolve(import.meta.dirname, '..')

/** CI's three size steps, in CI's order, with the script each one runs. */
export const CHECKS = [
  { step: 'Check Bundle Budgets', script: 'check-bundle-budgets.ts' },
  { step: 'Check Import Budgets', script: 'check-import-budgets.ts' },
  { step: 'Check Route Budgets', script: 'check-route-budgets.ts' },
] as const

/** One command to run, fully described: `execute` and the runner add nothing. */
export interface StepSpec {
  /** Name printed on the step's result line. */
  name: string
  /** `setup` failing stops the run; a `gate` failing is counted and the next gate runs. */
  kind: 'setup' | 'gate'
  cmd: string
  args: string[]
  /** Variables set on top of the parent environment, and variables removed from it. */
  env: { set: Record<string, string>; unset: string[] }
  /** Each step is the leader of its own process group, so a signal reaches every process it starts. */
  spawn: { detached: true }
}

export interface Inputs {
  /** `git status --porcelain` output. */
  porcelain: string
  /** Top-level names that hold at least one tracked file (`git ls-tree --name-only HEAD`). */
  trackedTopLevel: ReadonlySet<string>
  /** Paths changed between the merge-base and HEAD. */
  changed: readonly string[]
  mergeBase: string
  head: string
  /** Commits on origin/main that HEAD does not have. */
  behind: number
  /** The scratch directory for the base file and the base worktree. */
  scratch: string
}

export type Plan =
  | { kind: 'refuse'; lines: string[] }
  | { kind: 'run'; lines: string[]; steps: StepSpec[]; head: string }

/** The package directories (`packages/<category>/<name>`) whose size-moving files changed. */
export function changedPackages(paths: readonly string[]): string[] {
  const dirs = new Set<string>()
  for (const path of paths) {
    if (!movesLibSizes(path)) continue
    const parts = path.split('/')
    if (parts[0] === 'packages' && parts.length >= 4) dirs.add(parts.slice(0, 3).join('/'))
  }

  return [...dirs].sort()
}

/** Uncommitted paths split into those that block a run and those that cannot affect it. */
export function classifyUncommitted(
  porcelain: string,
  trackedTopLevel: ReadonlySet<string>,
): { modified: string[]; untracked: string[]; outside: string[] } {
  const modified: string[] = []
  const untracked: string[] = []
  const outside: string[] = []
  for (const line of porcelain.split('\n')) {
    if (line.length <= 3) continue
    const path = line.slice(3).split(' -> ').pop() ?? ''
    if (!line.startsWith('??')) modified.push(path)
    else if (trackedTopLevel.has(path.split('/')[0] ?? '')) untracked.push(path)
    else outside.push(path)
  }

  return { modified, untracked, outside }
}

const list = (paths: readonly string[]): string =>
  paths.slice(0, 10).join(', ') + (paths.length > 10 ? `, and ${paths.length - 10} more` : '')

/**
 * Every decision of a run: refuse (with the reason) or run, and then exactly
 * which steps, in which order, with which command, env and spawn options.
 */
export function planRun(inputs: Inputs): Plan {
  const { modified, untracked, outside } = classifyUncommitted(
    inputs.porcelain,
    inputs.trackedTopLevel,
  )
  const notes =
    outside.length > 0
      ? [`[check-budgets-pr] ignored, outside every tracked directory: ${list(outside)}`]
      : []
  if (modified.length > 0 || untracked.length > 0) {
    const lines = [
      '✗ not judged: this command judges HEAD, and uncommitted changes would not be measured.',
    ]
    if (modified.length > 0) lines.push(`  changed tracked files: ${list(modified)}. Commit them.`)
    if (untracked.length > 0) {
      lines.push(
        `  untracked files: ${list(untracked)}. Commit them if they belong to the change; remove them if they are leftovers.`,
      )
    }

    return { kind: 'refuse', lines: [...notes, ...lines] }
  }

  const rebuild = inputs.changed.some(movesLibSizes) || inputs.changed.some(movesRouteSizes)
  const behind =
    inputs.behind === 0
      ? 'up to date with origin/main'
      : `${inputs.behind} commit(s) behind origin/main`
  const lines = [
    ...notes,
    `[check-budgets-pr] HEAD ${inputs.head.slice(0, 9)} against base ${inputs.mergeBase.slice(0, 9)} (merge-base with origin/main; CI uses main's tip; ${behind}), ${inputs.changed.length} changed path(s)`,
    rebuild
      ? '[check-budgets-pr] a changed path can move a built size: the base is rebuilt'
      : '[check-budgets-pr] no changed path moves a built size: the base is not rebuilt, its ceilings are still read and every gate still judges',
  ]
  const packages = changedPackages(inputs.changed)
  if (packages.length > 0) lines.push(`[check-budgets-pr] changed packages: ${packages.join(', ')}`)

  const baseFile = join(inputs.scratch, 'size-base.json')
  const baseTree = join(inputs.scratch, 'size-base-tree')
  const step = (
    name: string,
    kind: StepSpec['kind'],
    args: string[],
    env: StepSpec['env'],
  ): StepSpec => ({
    name,
    kind,
    cmd: 'bun',
    args,
    env,
    spawn: { detached: true },
  })
  const none = { set: {}, unset: [] }
  // CI's PR-mode env; no Verify Modes step recorded route sizes here, so the
  // route check must build its cells itself.
  const prMode = {
    set: { PYREON_SIZE_MODE: 'pr', PYREON_SIZE_BASE: baseFile },
    unset: ['PYREON_SIZE_ROUTES_OUT'],
  }

  return {
    kind: 'run',
    head: inputs.head.slice(0, 9),
    lines,
    steps: [
      step("bootstrap (head's lib/)", 'setup', [join(REPO_ROOT, 'scripts', 'bootstrap.ts')], none),
      step('Prepare size base', 'setup', sizeBaseArgs(inputs.mergeBase, baseFile, baseTree), none),
      ...CHECKS.map((c) => step(c.step, 'gate', [join(REPO_ROOT, 'scripts', c.script)], prMode)),
    ],
  }
}

/** The arguments of CI's `Prepare size base` step. */
export function sizeBaseArgs(ref: string, out: string, dir: string): string[] {
  return [
    join(REPO_ROOT, 'scripts', 'size-base.ts'),
    `--ref=${ref}`,
    `--out=${out}`,
    `--dir=${dir}`,
  ]
}

/** The environment a step runs with. */
export function stepEnv(
  parent: Readonly<Record<string, string | undefined>>,
  step: Pick<StepSpec, 'env'>,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...parent, ...step.env.set }
  for (const name of step.env.unset) delete env[name]
  return env
}

const GROWTH_RE =
  /^(.+?): this change adds \+(\d+) B \((\d+) → (\d+) B\), [\d.]+% against an allowance of (\d+) B/

const OVER_RE = /^(.+?): (?:new entry, )?(\d+) B is over its ceiling of (\d+) B by (\d+) B/
const ADDED_RE = /this change adds \+(\d+) B/
const FAMILY_TOTAL_RE = /^[^:]+: \d+ of \d+ entr(?:y|ies) failed, /

/**
 * The failing verdict lines of one gate's output (`  ✗ …`, written by
 * `formatVerdicts`), each reduced to the entry and the bytes it is over by.
 * Any other `✗` line (a build or measurement failure) is kept as it is.
 */
export function failureSummary(output: string): string[] {
  const lines: string[] = []
  for (const raw of output.split('\n')) {
    const line = raw.trim()
    if (!line.startsWith('✗ ')) continue
    const text = line.slice(2)
    // The family total (`bundle sizes: 1 of 66 entries failed, …`) repeats the entries above it.
    if (FAMILY_TOTAL_RE.test(text)) continue
    const growth = GROWTH_RE.exec(text)
    if (growth) {
      const [, id, added, from, to, allowance] = growth
      lines.push(
        `${id}: +${added} B (${from} → ${to} B), allowance ${allowance} B, over the allowance by ${Number(added) - Number(allowance)} B`,
      )
      continue
    }
    const over = OVER_RE.exec(text)
    if (over) {
      const [, id, size, ceiling, by] = over
      const added = ADDED_RE.exec(text)
      const delta = added ? ` (this change adds +${added[1]} B)` : ''
      lines.push(`${id}: ${size} B, ceiling ${ceiling} B, over the ceiling by ${by} B${delta}`)
      continue
    }
    lines.push(text)
  }

  return lines
}

export interface Result {
  status: number
  output: string
  seconds: number
}

export interface Deps {
  run: (step: StepSpec) => Promise<Result>
  out: (line: string) => void
  err: (line: string) => void
  verbose: boolean
}

const tail = (output: string, n: number): string =>
  output.trimEnd().split('\n').slice(-n).join('\n')

/** Carries out a plan; returns the exit code. Decides nothing the plan did not say. */
export async function execute(plan: Plan, deps: Deps): Promise<number> {
  if (plan.kind === 'refuse') {
    for (const line of plan.lines) deps.err(line)
    return 1
  }
  for (const line of plan.lines) deps.out(line)
  const started = Date.now()
  let failed = 0
  for (const step of plan.steps) {
    const r = await deps.run(step)
    if (deps.verbose) deps.out(r.output.trimEnd())
    const time = `${r.seconds.toFixed(1)}s`
    if (r.status === 0) {
      deps.out(`✓ ${step.name}${step.kind === 'gate' ? ' (pr mode)' : ''}, ${time}`)
      continue
    }
    if (step.kind === 'setup') {
      deps.err(`✗ ${step.name} failed (exit ${r.status}), ${time}\n${tail(r.output, 40)}`)
      return 1
    }
    failed += 1
    deps.err(`✗ ${step.name} (pr mode) failed (exit ${r.status}), ${time}`)
    const summary = failureSummary(r.output)
    if (summary.length > 0) for (const line of summary) deps.err(`    ${line}`)
    else deps.err(tail(r.output, 30))
  }
  const gates = plan.steps.filter((s) => s.kind === 'gate').length
  const total = `${((Date.now() - started) / 1000).toFixed(1)}s`
  if (failed > 0) {
    deps.err(
      `✗ HEAD ${plan.head}: ${failed} of ${gates} size gates fail in pr mode (${total}). Shrink the entry, or accept the size with the scoped --update=<id> of that gate and say in the PR what the bytes bought.`,
    )

    return 1
  }
  deps.out(`✓ HEAD ${plan.head}: all ${gates} size gates pass in pr mode (${total})`)

  return 0
}

export interface Options {
  scratch: string
  verbose: boolean
}

export function parseArgs(args: readonly string[]): Options {
  let scratch = tmpdir()
  let verbose = false
  for (const arg of args) {
    if (arg.startsWith('--scratch=')) scratch = resolve(arg.slice('--scratch='.length))
    else if (arg === '--verbose') verbose = true
    else {
      throw new Error(
        `[Pyreon] check-budgets-pr: unknown argument ${arg}. Usage: bun run check-budgets-pr [--scratch=<dir>] [--verbose]`,
      )
    }
  }

  return { scratch, verbose }
}

// ── Signals ────────────────────────────────────────────────────────────────

const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const
type Signal = keyof typeof SIGNALS

/** How long the step group gets to stop on its own before SIGKILL. */
export const STOP_DEADLINE_MS = 2500

let activeGroup: number | undefined
let removeScratch: (() => void) | undefined

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** Live (non-zombie) members of process group `pgid`. */
function groupAlive(pgid: number): boolean {
  const ps = spawnSync('ps', ['-A', '-o', 'pgid=,stat='], { encoding: 'utf8' })
  return ps.stdout.split('\n').some((line) => {
    const [group, stat] = line.trim().split(/\s+/)
    return Number(group) === pgid && stat !== undefined && !stat.startsWith('Z')
  })
}

/**
 * Stops process group `pgid` and returns once no member is left.
 *
 * One signal is not enough. A step whose code is synchronous (size-base is a
 * chain of `spawnSync` calls) runs its handlers only between turns of its event
 * loop, so when the signal kills the child it is waiting on, it simply starts
 * the next command, which never saw the signal. The signal is therefore sent
 * again every 100 ms. Whatever is alive after `STOP_DEADLINE_MS` gets SIGKILL,
 * and this waits (polling, no fixed sleep) until the group is gone, so the
 * caller never removes the worktree while a step still writes into it.
 */
function stopGroup(pgid: number, signal: Signal): void {
  const send = (sig: Signal | 'SIGKILL'): boolean => {
    try {
      process.kill(-pgid, sig)
      return true
    } catch {
      return false
    }
  }
  const deadline = Date.now() + STOP_DEADLINE_MS
  while (send(signal) && groupAlive(pgid)) {
    if (Date.now() > deadline) {
      send('SIGKILL')
      while (groupAlive(pgid)) sleep(20)
      return
    }
    sleep(100)
  }
}

function installSignalHandlers(): void {
  for (const signal of Object.keys(SIGNALS) as Signal[]) {
    process.on(signal, () => {
      if (activeGroup !== undefined) stopGroup(activeGroup, signal)
      // The group is gone: nothing writes into the scratch tree any more.
      removeScratch?.()
      console.error(
        `✗ stopped by ${signal}${removeScratch ? '; base worktree and scratch directory removed' : ''}`,
      )
      process.exit(128 + SIGNALS[signal])
    })
  }
}

/** The real runner: one step, as its spec says, capturing stdout and stderr in order. */
export function runStep(step: StepSpec): Promise<Result> {
  const started = Date.now()
  return new Promise((done) => {
    const child = spawn(step.cmd, step.args, {
      ...step.spawn,
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: stepEnv(process.env, step) as NodeJS.ProcessEnv,
    })
    activeGroup = child.pid
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    const finish = (status: number, extra = ''): void => {
      activeGroup = undefined
      done({ status, output: output + extra, seconds: (Date.now() - started) / 1000 })
    }
    child.on('error', (err) => finish(1, `\n${err.message}`))
    child.on('close', (code, signal) =>
      finish(code ?? (signal === null ? 1 : 128 + (SIGNALS[signal as Signal] ?? 0))),
    )
  })
}

function git(args: readonly string[]): string {
  const r = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' })
  if (r.status !== 0) {
    throw new Error(
      `[Pyreon] check-budgets-pr: git ${args.join(' ')} failed.\n${r.stdout}${r.stderr}`,
    )
  }
  // trimEnd only: the first line of `status --porcelain` may start with a space.
  return r.stdout.trimEnd()
}

async function main(): Promise<void> {
  installSignalHandlers()
  const options = parseArgs(process.argv.slice(2))
  mkdirSync(options.scratch, { recursive: true })
  const scratch = mkdtempSync(join(options.scratch, 'pyreon-budgets-pr-'))
  // size-base.ts registers the worktree for removal itself; registering it here
  // too covers that step being killed before its own handlers ran.
  const removeTree = removeOnExit(join(scratch, 'size-base-tree'), { gitWorktree: REPO_ROOT })
  const removeDir = removeOnExit(scratch)
  removeScratch = () => {
    removeTree()
    removeDir()
  }

  const mergeBase = git(['merge-base', 'HEAD', 'origin/main'])
  const plan = planRun({
    porcelain: git(['status', '--porcelain']),
    trackedTopLevel: new Set(git(['ls-tree', '--name-only', 'HEAD']).split('\n')),
    changed: git(['diff', '--name-only', mergeBase, 'HEAD']).split('\n').filter(Boolean),
    mergeBase,
    head: git(['rev-parse', 'HEAD']),
    behind: Number(git(['rev-list', '--count', 'HEAD..origin/main'])),
    scratch,
  })
  const code = await execute(plan, {
    run: runStep,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    verbose: options.verbose,
  })
  removeScratch()
  process.exit(code)
}

if (isModuleEntry(import.meta)) await main()
