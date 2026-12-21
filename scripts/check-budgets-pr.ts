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
 * - It refuses to run with uncommitted changes: the base is diffed against
 *   HEAD, while `lib/` would be built from the working tree, so the result
 *   would describe neither.
 *
 * Run after committing, before pushing:
 *
 *   bun run check-budgets-pr [--scratch=<dir>] [--verbose]
 *
 * `--scratch` is the parent of the scratch directory (default: the OS temp
 * directory). The base worktree there is about 2 GB while it exists; it is
 * removed on every exit path (`remove-on-exit.ts`). Each step runs in its own
 * process group, and SIGINT, SIGTERM or SIGHUP is passed to that whole group,
 * so Ctrl-C (or a signal sent to this process alone) stops the run at once
 * and exits with 128 + the signal number.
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

export type Step = 'bootstrap' | 'Prepare size base' | (typeof CHECKS)[number]['step']

/**
 * The steps to run for a change, and a note on what `size-base.ts` will
 * rebuild. The steps never depend on the changed paths: see the header.
 */
export function planFor(changed: readonly string[]): { steps: Step[]; note: string } {
  const rebuild = changed.some(movesLibSizes) || changed.some(movesRouteSizes)
  return {
    steps: ['bootstrap', 'Prepare size base', ...CHECKS.map((c) => c.step)],
    note: rebuild
      ? 'a changed path can move a built size: the base is rebuilt'
      : 'no changed path moves a built size: the base is not rebuilt, its ceilings are still read and every gate still judges',
  }
}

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

/** The paths of `git status --porcelain` output (renames: the new path). */
export function uncommittedPaths(porcelain: string): string[] {
  return porcelain
    .split('\n')
    .filter((line) => line.length > 3)
    .map((line) => line.slice(3).split(' -> ').pop() ?? '')
    .filter(Boolean)
}

/** The refusal printed when the working tree is not clean, or undefined when it is. */
export function uncommittedRefusal(paths: readonly string[]): string | undefined {
  if (paths.length === 0) return undefined
  const shown =
    paths.slice(0, 10).join(', ') + (paths.length > 10 ? `, and ${paths.length - 10} more` : '')

  return `✗ not judged: uncommitted changes (${shown}). This command judges HEAD, and those changes would not be measured. Commit or stash them, then run it again.`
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

/**
 * The environment of the three check steps: CI's `PYREON_SIZE_MODE=pr` and
 * `PYREON_SIZE_BASE`, without `PYREON_SIZE_ROUTES_OUT` (no `Verify Modes` step
 * ran here, so the route check builds its cells itself).
 */
export function checkEnv(
  env: Readonly<Record<string, string | undefined>>,
  baseFile: string,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {
    ...env,
    PYREON_SIZE_MODE: 'pr',
    PYREON_SIZE_BASE: baseFile,
  }
  delete out.PYREON_SIZE_ROUTES_OUT
  return out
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
//
// A step that blocks in `spawnSync` runs its own signal handlers only when its
// child returns, and each step is a chain of such calls (size-base → bootstrap
// → a build). A signal sent to this process alone therefore used to wait for
// the whole chain. Each step now runs in its own process group; on a signal the
// whole group gets it (repeatedly, see `stopGroup`), this process waits until
// every member has exited (so nothing still writes into the scratch tree), then
// exits, and the `exit` handler of `remove-on-exit.ts` removes the scratch.

const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const
type Signal = keyof typeof SIGNALS

let activeGroup: number | undefined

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
 * Stops process group `pgid` and waits until no member is left.
 *
 * One signal is not enough. A step whose code is synchronous (size-base is a
 * chain of `spawnSync` calls) runs its handlers only between turns of its event
 * loop, so when the signal kills the child it is waiting on, it simply starts
 * the next command, which never saw the signal. The signal is therefore sent
 * again every 200 ms: each new command dies at once, the failed command throws,
 * and the step unwinds through its own `finally` cleanup. Whatever is still
 * alive after 5 s gets SIGKILL; the base worktree and the scratch directory are
 * then removed by this process.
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
  const deadline = Date.now() + 5000
  while (send(signal) && groupAlive(pgid)) {
    if (Date.now() > deadline) {
      send('SIGKILL')
      sleep(300)
      return
    }
    sleep(200)
  }
}

function installSignalHandlers(): void {
  for (const signal of Object.keys(SIGNALS) as Signal[]) {
    process.on(signal, () => {
      if (activeGroup !== undefined) stopGroup(activeGroup, signal)
      console.error(`✗ stopped by ${signal}; scratch directory removed`)
      // `process.exit` fires the `exit` event, where `remove-on-exit.ts` removes
      // the scratch directory and unregisters the base worktree.
      process.exit(128 + SIGNALS[signal])
    })
  }
}

interface Result {
  status: number
  output: string
  seconds: number
}

/** Runs one step in its own process group, capturing stdout and stderr in order. */
function runStep(
  cmd: string,
  args: readonly string[],
  env?: Record<string, string | undefined>,
): Promise<Result> {
  const started = Date.now()
  return new Promise((done) => {
    const child = spawn(cmd, args, {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: (env ?? process.env) as NodeJS.ProcessEnv,
      detached: true,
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

  return r.stdout.trim()
}

const tail = (output: string, n: number): string =>
  output.trimEnd().split('\n').slice(-n).join('\n')

async function main(): Promise<void> {
  installSignalHandlers()
  const options = parseArgs(process.argv.slice(2))
  const started = Date.now()

  const refusal = uncommittedRefusal(uncommittedPaths(git(['status', '--porcelain'])))
  if (refusal !== undefined) {
    console.error(refusal)
    process.exit(1)
  }

  const base = git(['merge-base', 'HEAD', 'origin/main'])
  const head = git(['rev-parse', '--short=9', 'HEAD'])
  const changed = git(['diff', '--name-only', base, 'HEAD']).split('\n').filter(Boolean)
  const plan = planFor(changed)
  console.log(
    `[check-budgets-pr] HEAD ${head} against base ${base.slice(0, 9)} (merge-base with origin/main; CI uses main's tip), ${changed.length} changed path(s); ${plan.note}`,
  )
  const packages = changedPackages(changed)
  if (packages.length > 0) {
    console.log(`[check-budgets-pr] changed packages: ${packages.join(', ')}`)
  }

  const boot = await runStep('bun', [join(REPO_ROOT, 'scripts', 'bootstrap.ts')])
  if (boot.status !== 0) {
    console.error(
      `✗ bootstrap (rebuild the head's lib/) failed, ${boot.seconds.toFixed(1)}s\n${tail(boot.output, 40)}`,
    )
    process.exit(1)
  }
  console.log(`✓ head lib/ up to date (bootstrap), ${boot.seconds.toFixed(1)}s`)

  mkdirSync(options.scratch, { recursive: true })
  const scratch = mkdtempSync(join(options.scratch, 'pyreon-budgets-pr-'))
  const baseFile = join(scratch, 'size-base.json')
  const baseTree = join(scratch, 'size-base-tree')
  // size-base.ts registers the worktree for removal itself; registering it here
  // too covers that child being killed before its own handlers ran.
  const removeTree = removeOnExit(baseTree, { gitWorktree: REPO_ROOT })
  const removeScratch = removeOnExit(scratch)
  let failed = 0
  try {
    const prep = await runStep('bun', sizeBaseArgs(base, baseFile, baseTree))
    if (options.verbose) console.log(prep.output.trimEnd())
    if (prep.status !== 0) {
      console.error(
        `✗ Prepare size base failed, ${prep.seconds.toFixed(1)}s\n${tail(prep.output, 40)}`,
      )
      process.exit(1)
    }
    console.log(`✓ Prepare size base, ${prep.seconds.toFixed(1)}s`)

    const env = checkEnv(process.env, baseFile)
    for (const check of CHECKS) {
      const r = await runStep('bun', [join(REPO_ROOT, 'scripts', check.script)], env)
      if (options.verbose) console.log(r.output.trimEnd())
      if (r.status === 0) {
        console.log(`✓ ${check.step} (pr mode), ${r.seconds.toFixed(1)}s`)
        continue
      }
      failed += 1
      console.error(`✗ ${check.step} (pr mode) failed (exit ${r.status}), ${r.seconds.toFixed(1)}s`)
      const summary = failureSummary(r.output)
      if (summary.length > 0) for (const line of summary) console.error(`    ${line}`)
      else console.error(tail(r.output, 30))
    }
  } finally {
    removeTree()
    removeScratch()
  }

  const total = `${((Date.now() - started) / 1000).toFixed(1)}s`
  if (failed > 0) {
    console.error(
      `✗ HEAD ${head}: ${failed} of ${CHECKS.length} size gates fail in pr mode (${total}). Shrink the entry, or accept the size with the scoped --update=<id> of that gate and say in the PR what the bytes bought.`,
    )
    process.exit(1)
  }
  console.log(`✓ HEAD ${head}: all ${CHECKS.length} size gates pass in pr mode (${total})`)
}

if (isModuleEntry(import.meta)) await main()
