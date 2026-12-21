#!/usr/bin/env bun
/**
 * check-budgets-pr — the three size gates of CI's `Build` job, run locally the
 * way CI runs them on a pull request.
 *
 * A pull request is judged in PR mode: each bundle, minimal import and zero
 * route is compared with the same entry on the commit the change is based on,
 * and fails when it grew by more than the per-PR allowance (see
 * `size-budget-policy.ts`). A plain local `bun run check-bundle-budgets` runs
 * in local mode instead, which only reports ceilings, so a change can pass
 * locally and still fail CI. This script reproduces CI's steps:
 *
 *   1. `Prepare size base`: `scripts/size-base.ts --ref=<base> --out=<f> --dir=<d>`
 *      with `PYREON_SIZE_MODE=pr` and `PYREON_SIZE_BASE=<f>` for the next steps;
 *   2. `Check Bundle Budgets`, `Check Import Budgets`, `Check Route Budgets`
 *      (`bun run check-*-budgets`, no flags, judged through that env).
 *
 * Differences from CI, all on purpose:
 *
 * - The base is `git merge-base HEAD origin/main`, the commit this branch
 *   forked from. CI uses the first parent of its merge ref (the tip of main);
 *   locally the head is not merged with main, so the fork point is the base
 *   that measures only this branch's own bytes.
 * - CI's route check reads the sizes its `Verify Modes` step recorded
 *   (`PYREON_SIZE_ROUTES_OUT`). Here that variable is removed, so
 *   `check-route-budgets.ts` builds the same size-judged cells itself.
 * - The head's `lib/` is brought up to date first (`scripts/bootstrap.ts`,
 *   incremental): CI measures freshly built `lib/` trees, and a stale one
 *   measures low.
 *
 * The underlying gates measure every package and cannot be restricted to a
 * subset, so all of them run, as in CI. The changed packages are printed for
 * orientation only. When no changed path can move a size, nothing is built.
 *
 * Run after committing (the base is diffed against HEAD, not the working tree),
 * before pushing:
 *
 *   bun run check-budgets-pr [--scratch=<dir>] [--verbose]
 *
 * `--scratch` is the parent of the scratch directory (default: the OS temp
 * directory). The base worktree there is about 2 GB while it exists; it is
 * removed on every exit path, Ctrl-C included (`remove-on-exit.ts`).
 */

import { spawnSync } from 'node:child_process'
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

/** Which size families a list of changed paths can move. */
export function budgetRelevance(paths: readonly string[]): { lib: boolean; routes: boolean } {
  return { lib: paths.some(movesLibSizes), routes: paths.some(movesRouteSizes) }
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

interface Result {
  status: number
  output: string
  seconds: number
}

/** Runs a command, capturing stdout and stderr together in order. */
function run(
  cmd: string,
  args: readonly string[],
  env?: Record<string, string | undefined>,
): Result {
  const started = Date.now()
  const r = spawnSync(cmd, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
    env: (env ?? process.env) as NodeJS.ProcessEnv,
  })
  return {
    status: r.status ?? 1,
    output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`,
    seconds: (Date.now() - started) / 1000,
  }
}

function git(args: readonly string[]): string {
  const r = run('git', args)
  if (r.status !== 0) {
    throw new Error(`[Pyreon] check-budgets-pr: git ${args.join(' ')} failed.\n${r.output}`)
  }
  return r.output.trim()
}

const tail = (output: string, n: number): string =>
  output.trimEnd().split('\n').slice(-n).join('\n')

function main(): void {
  const options = parseArgs(process.argv.slice(2))
  const started = Date.now()

  const base = git(['merge-base', 'HEAD', 'origin/main'])
  const changed = git(['diff', '--name-only', base, 'HEAD']).split('\n').filter(Boolean)
  const relevance = budgetRelevance(changed)
  console.log(
    `[check-budgets-pr] base ${base.slice(0, 9)} (merge-base of HEAD and origin/main), ${changed.length} changed path(s)`,
  )

  const dirty = git(['status', '--porcelain'])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.slice(3))
  if (dirty.some(movesRouteSizes)) {
    console.log(
      '[check-budgets-pr] note: uncommitted changes can move sizes; the base diff sees committed changes only. Commit first.',
    )
  }

  if (!relevance.lib && !relevance.routes) {
    console.log(
      '✓ no budget-relevant change versus the base: no changed path can move a bundle, import or route size.',
    )
    return
  }
  const packages = changedPackages(changed)
  if (packages.length > 0) {
    console.log(`[check-budgets-pr] changed packages: ${packages.join(', ')}`)
  }

  const boot = run('bun', [join(REPO_ROOT, 'scripts', 'bootstrap.ts')])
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
    const prep = run('bun', sizeBaseArgs(base, baseFile, baseTree))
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
      const r = run('bun', [join(REPO_ROOT, 'scripts', check.script)], env)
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
      `✗ ${failed} of ${CHECKS.length} size gates fail in pr mode (${total}). Shrink the entry, or accept the size with the scoped --update=<id> of that gate and say in the PR what the bytes bought.`,
    )
    process.exit(1)
  }
  console.log(`✓ all ${CHECKS.length} size gates pass in pr mode (${total})`)
}

if (isModuleEntry(import.meta)) main()
