#!/usr/bin/env bun
/**
 * Static regression gate for CI's resource-prioritisation contract.
 *
 * GitHub Actions has no job priority. The only reliable way to keep a broken
 * commit from occupying the org-wide runner pool is to keep expensive jobs
 * ineligible until the cheap Fast Gates job succeeds, then let matrix
 * fail-fast cancel sibling cells after the first real failure.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface JobBlock {
  name: string
  body: string
}

export function parseJobBlocks(workflow: string): JobBlock[] {
  const lines = workflow.split('\n')
  const jobs: JobBlock[] = []
  let inJobs = false
  let name: string | null = null
  let body: string[] = []
  const flush = () => {
    if (name !== null) jobs.push({ name, body: body.join('\n') })
    body = []
  }
  for (const line of lines) {
    if (line === 'jobs:') {
      inJobs = true
      continue
    }
    if (inJobs && /^[a-z]/.test(line)) {
      flush()
      name = null
      inJobs = false
    }
    if (!inJobs) continue
    const match = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line)
    if (match) {
      flush()
      name = match[1]!
    } else if (name !== null) {
      body.push(line)
    }
  }
  flush()

  return jobs
}

const EXPENSIVE_JOBS = [
  'typecheck-cell',
  'test-cell',
  'e2e-suite',
  'scaffold-smoke-cell',
  'build',
  'test-browser',
  'release-build',
  'bootstrap-exit-codes',
] as const

const MATRIX_JOBS = ['typecheck-cell', 'test-cell', 'e2e-suite', 'scaffold-smoke-cell'] as const

export function findCiFailFastViolations(workflow: string, aggregateScript: string): string[] {
  const jobs = new Map(parseJobBlocks(workflow).map((job) => [job.name, job.body]))
  const violations: string[] = []

  for (const name of EXPENSIVE_JOBS) {
    const body = jobs.get(name)
    if (body === undefined) {
      violations.push(`missing expensive job: ${name}`)
      continue
    }
    if (!/^ {4}needs:\s*\[install, fast-gates\]\s*$/m.test(body)) {
      violations.push(`${name}: must need [install, fast-gates]`)
    }
    if (!body.includes("needs.install.result == 'success'")) {
      violations.push(`${name}: must require Install success`)
    }
    if (!body.includes("needs.fast-gates.result == 'success'")) {
      violations.push(`${name}: must require Fast Gates success`)
    }
  }

  for (const name of MATRIX_JOBS) {
    const body = jobs.get(name)
    if (body !== undefined && !/^ {6}fail-fast:\s*true\s*$/m.test(body)) {
      violations.push(`${name}: matrix must use fail-fast: true`)
    }
  }

  const aggregateBody = jobs.get('test')
  const aggregateNeeds =
    'needs: [install, fast-gates, typecheck-cell, test-cell, e2e-suite, scaffold-smoke-cell]'
  if (aggregateBody === undefined || !aggregateBody.includes(aggregateNeeds)) {
    violations.push('Test aggregate must not occupy a runner while matrices execute')
  }
  const jobCondition = (body: string | undefined) =>
    /^ {4}if:\s*(.+)$/m
      .exec(body ?? '')?.[1]
      ?.replace(/^\$\{\{\s*|\s*\}\}$/g, '')
      .trim()
  if (jobCondition(aggregateBody) !== '!cancelled()') {
    violations.push(
      'Test aggregate must run after failed prerequisites and respect workflow cancellation',
    )
  }
  // Fast Gates starts at level 1, beside Install. Every DAG level costs a full
  // queue round under load (a job is created when its needs finish, then
  // waits for a runner: Fast Gates waited a median 35 min, p90 115, on
  // 2026-11-18 → 11-23), and it reads nothing from Install. The preflight
  // property is unchanged: every expensive job still needs both.
  if (/^ {4}needs:/m.test(jobs.get('fast-gates') ?? '') || jobCondition(jobs.get('fast-gates')) !== undefined) {
    violations.push('Fast Gates must not wait for Install: it runs at level 1, beside it (no needs:, no if:)')
  }

  const workflowFailFastMarkers = [
    'first failing category: $category',
    'e2e suite failed::$suite',
    'scaffold-smoke.ts --fail-fast $MEMBERS',
  ]
  for (const marker of workflowFailFastMarkers) {
    if (!workflow.includes(marker)) {
      violations.push(`missing within-cell fail-fast contract: ${marker}`)
    }
  }

  if (!aggregateScript.includes("if (name === 'Fast Gates') return 'preflight'")) {
    violations.push('Test aggregate must wait for and validate Fast Gates')
  }

  return violations
}

/**
 * Every job of the run waits for Install. Its checkout has a limit of its own, and a second step repeats it when the
 * first one did not succeed; the second one decides.
 */
function retriesCheckout(job: string): boolean {
  const steps = job.split(/^ {6}- /m).slice(1)
  const [first, second, ...more] = steps.filter((step) => step.includes('uses: actions/checkout@'))
  if (first === undefined || second === undefined || more.length > 0) return false
  const limited = (step: string) => /^ {8}timeout-minutes: [1-5]$/m.test(step)
  const lenient = (step: string) => step.includes('continue-on-error')
  const inputs = (step: string) => /uses: (\S+)[\s\S]*fetch-depth: (\d+)/.exec(step)?.slice(1).join(' ')

  return (
    steps.indexOf(first) === 0 &&
    steps.indexOf(second) === 1 &&
    limited(first) &&
    limited(second) &&
    /^ {8}id: checkout$/m.test(first) &&
    /^ {8}continue-on-error: true$/m.test(first) &&
    /^ {8}if: steps\.checkout\.outcome != 'success'$/m.test(second) &&
    !lenient(second) &&
    inputs(first) !== undefined &&
    inputs(first) === inputs(second)
  )
}

/** Scheduling optimizations must preserve selection and single-writer caches. */
export function findCiSchedulingViolations(workflow: string, setupAction: string): string[] {
  const code = workflow
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
  const jobs = new Map(parseJobBlocks(code).map((job) => [job.name, job.body]))
  const errors: string[] = []
  const install = jobs.get('install') ?? ''
  if (!retriesCheckout(install)) errors.push('Install must stop a hanging checkout at its own limit and try it once more, with the same inputs')
  const scaffold = jobs.get('scaffold-smoke-cell') ?? ''
  if (
    !scaffold.includes("PYREON_BOOTSTRAP_SKIP: '1'") ||
    !scaffold.includes('uses: ./.github/actions/setup-pyreon') ||
    scaffold.includes("restore-bootstrap: 'false'")
  )
    errors.push('scaffold must restore lib/ once and skip rebuilding it for temporary workspaces')
  for (const profile of ['--profile="$prefix"', '--profile=e2e', '--profile=scaffold']) {
    if (!install.includes(profile)) errors.push(`missing workload-specific batching: ${profile}`)
  }
  const tests = jobs.get('test-cell') ?? ''
  const nativeSteps = tests
    .split(/^ {6}- /m)
    .slice(1)
    .filter(
      (step) =>
        step.includes('native-verdicts-ci-') || step.includes('snapshot-native-verdict-cache.ts'),
    )
  if (
    tests.includes('native-verdicts-ci-${{ runner.os }}-${{ matrix.name }}') ||
    nativeSteps.length === 0 ||
    nativeSteps.some((step) => {
      const saving =
        step.includes('actions/cache/save@') ||
        step.includes('snapshot-native-verdict-cache.ts .cache/pyreon-native-validate ')
      const condition = saving
        ? "always() && contains(matrix.members, 'native-rest')"
        : "contains(matrix.members, 'native-rest')"

      return !step.includes(`if: ${condition}`)
    })
  )
    errors.push('native-rest cache ownership must follow membership, not batch name')
  if (!(jobs.get('test') ?? '').includes('NEEDS_JSON: ${{ toJSON(needs) }}'))
    errors.push('Test must validate scheduler results and selection outputs')
  if (/restore-keys:\s*node-modules-/m.test(setupAction))
    errors.push('node_modules must not download a stale prefix tree that fallback discards')

  return errors
}

/**
 * Cache actions must archive immutable records, even while cancelled workers run.
 *
 * A job may restore more than one store (the default branch's, then the ref's
 * own). Every hydrate after the first must pass `--merge`: without it the
 * snapshot REPLACES the live directory and the earlier store is silently
 * discarded, which reads as an ordinary cold cache.
 */
export function findNativeCacheSnapshotViolations(workflow: string): string[] {
  const errors: string[] = []
  const live = '.cache/pyreon-native-validate'
  const archive = `${live}-archive`
  const condition = (step: string) => /^ {8}if:\s*(.+)$/m.exec(step)?.[1]?.trim() ?? ''
  for (const job of parseJobBlocks(workflow)) {
    const steps = job.body.split(/^ {6}- /m).slice(1)
    let restores = 0
    steps.forEach((step, index) => {
      if (!/^\s+key:\s*native-verdicts-ci-/m.test(step)) return
      const kind = /uses: actions\/cache\/(restore|save)@/.exec(step)?.[1]
      const adjacent = steps[index + (kind === 'restore' ? 1 : -1)] ?? ''
      const merging = kind === 'restore' && restores++ > 0
      const command =
        kind === 'restore' ? `${archive} ${live}${merging ? ' --merge' : ''}` : `${live} ${archive}`
      if (
        !kind ||
        !step.includes(`path: ${archive}\n`) ||
        !adjacent.includes(`run: bun scripts/snapshot-native-verdict-cache.ts ${command}\n`) ||
        condition(adjacent) !== condition(step) ||
        (kind === 'save' && !condition(step).includes('always()'))
      )
        errors.push(
          merging
            ? `${job.name}: a second native cache restore must hydrate with --merge, or it discards the first store`
            : `${job.name}: native cache ${kind ?? 'action'} must use a matching immutable snapshot step`,
        )
    })
  }

  return errors
}

/**
 * Every "what did this run change" selector reads its base from
 * `scripts/diff-base.ts` (on a PR: the merge commit's first parent).
 *
 * - No hand-rolled base: the event's `pull_request.base.sha` (stale once main
 *   moves before GitHub builds the merge ref — #4776), a literal `HEAD^1` /
 *   `HEAD~1`, or a three-dot diff against a fetched `origin/<base>`.
 * - No workflow-level `CI_BASE`: it is exported per job by the resolve step.
 * - A job that reads `CI_BASE` runs `bun scripts/diff-base.ts --github-env`
 *   before its first read.
 * - A job that calls `scripts/diff-base.ts` checks out with `fetch-depth` 0 or
 *   >= 2: the default depth 1 lacks the merge commit's parents (the helper
 *   then fails loudly — this catches it before a PR does).
 */
export function findDiffBaseViolations(workflow: string, file: string): string[] {
  const code = workflow
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
  const errors: string[] = []
  const forbidden: [RegExp, string][] = [
    [/pull_request\.base\.sha/, 'github.event.pull_request.base.sha'],
    [/HEAD(\^1|~1)\b/, 'a literal HEAD^1 / HEAD~1'],
    [/origin\/(\$\{\{ *github\.base_ref *\}\}|\$\{?BASE_REF\}?)\.\.\./, 'a three-dot diff against a fetched origin/<base>'],
  ]
  for (const [pattern, what] of forbidden) {
    if (pattern.test(code)) errors.push(`${file}: diff base from ${what}; use scripts/diff-base.ts`)
  }
  if (/^ {2}CI_BASE:/m.test(code)) errors.push(`${file}: CI_BASE must be exported per job by scripts/diff-base.ts, not set workflow-wide`)
  const resolve = 'bun scripts/diff-base.ts --github-env'
  for (const job of parseJobBlocks(code)) {
    const firstRead = job.body.search(/\$\{?CI_BASE\b/)
    if (firstRead !== -1) {
      const at = job.body.indexOf(resolve)
      if (at === -1 || at > firstRead) errors.push(`${file}: ${job.name} reads CI_BASE without running \`${resolve}\` first`)
    }
    if (job.body.includes('scripts/diff-base.ts')) {
      const depth = /^\s+fetch-depth:\s*(\d+)/m.exec(job.body)?.[1]
      if (depth === undefined || (depth !== '0' && Number(depth) < 2))
        errors.push(`${file}: ${job.name} calls scripts/diff-base.ts on a checkout without its parents (fetch-depth ${depth ?? '1 (default)'}); set fetch-depth: 2 or 0`)
    }
  }

  return errors
}

/** Superseded coverage PRs must release their lane; main runs must finish. */
export function findCoverageConcurrencyViolations(workflow: string): string[] {
  const concurrency = /^concurrency:\n((?:[ \t]+[^\n]*\n)*)/m.exec(workflow)?.[1] ?? ''
  const group = /^ {2}group:\s*(.+)$/m.exec(concurrency)?.[1]?.trim()
  const cancellation = /^ {2}cancel-in-progress:\s*(.+)$/m.exec(concurrency)?.[1]?.trim()

  return group === 'ci-main-${{ github.ref }}' &&
    cancellation === "${{ github.event_name == 'pull_request' && true || false }}"
    ? []
    : ['full coverage must cancel superseded PR runs and coalesce main runs by ref']
}

if (import.meta.main) {
  const root = join(import.meta.dirname, '..')
  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  const aggregate = readFileSync(join(root, 'scripts/ci-aggregate.ts'), 'utf8')
  const setup = readFileSync(join(root, '.github/actions/setup-pyreon/action.yml'), 'utf8')
  const violations = [
    ...findCoverageConcurrencyViolations(
      readFileSync(join(root, '.github/workflows/ci-main.yml'), 'utf8'),
    ),
    ...findCiFailFastViolations(workflow, aggregate),
    ...findCiSchedulingViolations(workflow, setup),
    ...readdirSync(join(root, '.github/workflows'))
      .filter((file) => file.endsWith('.yml'))
      .flatMap((file) =>
        findDiffBaseViolations(readFileSync(join(root, '.github/workflows', file), 'utf8'), file),
      ),
    ...['ci.yml', 'ci-main.yml', 'native-validate.yml'].flatMap((file) =>
      findNativeCacheSnapshotViolations(
        readFileSync(join(root, '.github/workflows', file), 'utf8'),
      ),
    ),
  ]
  if (violations.length > 0) {
    console.error(
      '[check-ci-fail-fast] FAILED — expensive CI can bypass preflight or ignore matrix fail-fast:',
    )
    for (const violation of violations) console.error(`  - ${violation}`)
    process.exit(1)
  }
  console.log(
    `[check-ci-fail-fast] ✓ ${EXPENSIVE_JOBS.length} expensive jobs wait for preflight; ${MATRIX_JOBS.length} matrices fail fast`,
  )
}
