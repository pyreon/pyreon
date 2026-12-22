/**
 * `scripts/check-budgets-pr.ts`: the local copy of CI's pull-request size
 * gates.
 *
 * Every decision of a run lives in `planRun` (refuse or run, the steps, their
 * env and spawn options) and is carried out by `execute`; `main` only gathers
 * git facts and passes the real runner in. So the tests here drive the same
 * functions a real run does: a change to what a run does cannot pass them by
 * living somewhere the tests do not look. `runStep` (the real runner) is run
 * for real to check that a step leads its own process group.
 */

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  changedPackages,
  CHECKS,
  classifyUncommitted,
  execute,
  failureSummary,
  type Inputs,
  parseArgs,
  type Plan,
  planRun,
  type Result,
  runStep,
  sizeBaseArgs,
  type StepSpec,
  stepEnv,
} from '../../../../../scripts/check-budgets-pr'
import { formatVerdicts, judgeFamily } from '../../../../../scripts/size-budget-policy'

const REPO_ROOT = resolve(import.meta.dirname, '../../../../..')
const ALL_STEPS = ["bootstrap (head's lib/)", 'Prepare size base', ...CHECKS.map((c) => c.step)]

const inputs = (over: Partial<Inputs> = {}): Inputs => ({
  porcelain: '',
  trackedTopLevel: new Set(['packages', 'scripts', 'examples', 'docs', 'package.json']),
  changed: [],
  mergeBase: 'b'.repeat(40),
  head: 'h'.repeat(40),
  behind: 0,
  scratch: '/s',
  ...over,
})

/** Runs a plan through `execute` with a fake runner; records the steps run and the output. */
async function drive(
  plan: Plan,
  status: (step: StepSpec) => Result = () => ({ status: 0, output: '', seconds: 0 }),
) {
  const ran: string[] = []
  const out: string[] = []
  const err: string[] = []
  const code = await execute(plan, {
    run: async (step) => {
      ran.push(step.name)
      return status(step)
    },
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    verbose: false,
  })

  return { code, ran, out, err }
}

describe('every gate runs, whatever changed', () => {
  // A change can fail CI without moving a byte: a lowered ceiling, a new import
  // scenario, a change to the measuring code. None of these moves a built size.
  const verdictOnly = [
    ['a lowered ceiling', ['scripts/size-budgets/packages/core.json']],
    ['a route ceiling', ['scripts/size-budgets/apps/ssr-showcase.json']],
    ['a new import scenario', ['scripts/import-budget-scenarios.ts']],
    ['the measuring code', ['scripts/check-bundle-budgets.ts']],
    ['the verdict rules', ['scripts/size-budget-policy.ts']],
    ['the route cells', ['scripts/verify-modes.ts']],
    ['nothing at all', []],
  ] as const

  it.each(verdictOnly)('%s: execute runs all five steps in order', async (_label, changed) => {
    const plan = planRun(inputs({ changed }))
    const { code, ran, out } = await drive(plan)
    expect(ran).toEqual(ALL_STEPS)
    expect(code).toBe(0)
    expect(out.at(-1)).toMatch(/all 3 size gates pass in pr mode/)
    expect(out.join('\n')).toMatch(
      /base is not rebuilt, its ceilings are still read and every gate still judges/,
    )
  })

  it('a source change runs the same five steps and says the base is rebuilt', async () => {
    const { ran, out } = await drive(planRun(inputs({ changed: ['packages/core/core/src/h.ts'] })))
    expect(ran).toEqual(ALL_STEPS)
    expect(out.join('\n')).toMatch(/the base is rebuilt/)
  })

  it('a failing gate does not stop the next gates; the run exits 1 naming the entry', async () => {
    const { code, ran, err } = await drive(planRun(inputs()), (step) =>
      step.name === 'Check Bundle Budgets'
        ? {
            status: 1,
            output: '  ✗ @pyreon/core: 7575 B is over its ceiling of 7000 B by 575 B (8.2%)',
            seconds: 1,
          }
        : { status: 0, output: '', seconds: 1 },
    )
    expect(ran).toEqual(ALL_STEPS)
    expect(code).toBe(1)
    expect(err).toContain('    @pyreon/core: 7575 B, ceiling 7000 B, over the ceiling by 575 B')
  })

  it('a failing setup step stops the run', async () => {
    const { code, ran } = await drive(planRun(inputs()), (step) =>
      step.name === 'Prepare size base'
        ? { status: 1, output: 'boom', seconds: 1 }
        : { status: 0, output: '', seconds: 1 },
    )
    expect(ran).toEqual(ALL_STEPS.slice(0, 2))
    expect(code).toBe(1)
  })

  it('why: a lowered ceiling fails pr mode with base sizes equal to the head (size-base wrote sizes: null)', () => {
    const verdicts = judgeFamily('pr', [{ id: '@pyreon/core', size: 7575, ceiling: 7000 }], {
      sizes: null,
      ceilings: { '@pyreon/core': 8333 },
    })
    expect(failureSummary(formatVerdicts('bundle sizes', 'pr', verdicts).lines.join('\n'))).toEqual(
      ['@pyreon/core: 7575 B, ceiling 7000 B, over the ceiling by 575 B'],
    )
  })

  it('the header names the merge-base, that CI uses main tip, and how far behind main the branch is', async () => {
    const { out } = await drive(planRun(inputs({ behind: 3 })))
    expect(out.join('\n')).toMatch(
      /against base bbbbbbbbb \(merge-base with origin\/main; CI uses main's tip; 3 commit\(s\) behind origin\/main\)/,
    )
  })
})

describe('uncommitted changes', () => {
  const tracked = new Set(['packages', 'scripts', 'examples'])

  it('splits porcelain into modified, untracked in a tracked directory, and outside every tracked directory', () => {
    expect(
      classifyUncommitted(
        ' M packages/core/core/src/h.ts\nR  scripts/a.ts -> scripts/b.ts\n?? scripts/size-budgets/packages/zz.json\n?? examples/leftover/\n?? stray-dir/\n',
        tracked,
      ),
    ).toEqual({
      modified: ['packages/core/core/src/h.ts', 'scripts/b.ts'],
      untracked: ['scripts/size-budgets/packages/zz.json', 'examples/leftover/'],
      outside: ['stray-dir/'],
    })
  })

  it('a changed tracked file refuses the run: nothing runs, exit 1, "Commit them", no stash advice', async () => {
    const plan = planRun(inputs({ porcelain: ' M scripts/size-budgets/packages/core.json\n' }))
    const { code, ran, err } = await drive(plan)
    expect(ran).toEqual([])
    expect(code).toBe(1)
    const text = err.join('\n')
    expect(text).toMatch(
      /^✗ not judged: this command judges HEAD, and uncommitted changes would not be measured\./,
    )
    expect(text).toMatch(
      /changed tracked files: scripts\/size-budgets\/packages\/core\.json\. Commit them\./,
    )
    expect(text).not.toMatch(/stash/i)
  })

  it('an untracked file in a tracked directory refuses the run and calls it a leftover to remove if it is one', async () => {
    const { code, ran, err } = await drive(
      planRun(inputs({ porcelain: '?? examples/leftover/\n' })),
    )
    expect(ran).toEqual([])
    expect(code).toBe(1)
    expect(err.join('\n')).toMatch(
      /untracked files: examples\/leftover\/\. Commit them if they belong to the change; remove them if they are leftovers\./,
    )
  })

  it('an untracked path outside every tracked directory does not refuse; it is listed as ignored', async () => {
    const { code, ran, out } = await drive(planRun(inputs({ porcelain: '?? stray-dir/\n' })))
    expect(ran).toEqual(ALL_STEPS)
    expect(code).toBe(0)
    expect(out[0]).toBe('[check-budgets-pr] ignored, outside every tracked directory: stray-dir/')
  })
})

describe('commands, environment and process groups', () => {
  const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')
  const plan = planRun(inputs())
  const steps = plan.kind === 'run' ? plan.steps : []

  it('Prepare size base: the CI step flags, with the base worktree inside the scratch directory', () => {
    expect(steps[1]?.args).toEqual(
      sizeBaseArgs('b'.repeat(40), '/s/size-base.json', '/s/size-base-tree'),
    )
    expect(sizeBaseArgs('r', '/o', '/d')).toEqual([
      join(REPO_ROOT, 'scripts', 'size-base.ts'),
      '--ref=r',
      '--out=/o',
      '--dir=/d',
    ])
    expect(ci).toContain(
      'bun scripts/size-base.ts --ref="$CI_BASE" --out="$RUNNER_TEMP/size-base.json" --dir="$RUNNER_TEMP/size-base-tree"',
    )
    expect(ci).toContain('echo "PYREON_SIZE_MODE=pr" >> "$GITHUB_ENV"')
    expect(ci).toContain('echo "PYREON_SIZE_BASE=$RUNNER_TEMP/size-base.json" >> "$GITHUB_ENV"')
  })

  it('the three gates are the CI steps, in CI order, running the same scripts', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    let at = ci.indexOf('- name: Prepare size base')
    expect(at).toBeGreaterThan(-1)
    for (const [i, check] of CHECKS.entries()) {
      const name = check.script.replace(/\.ts$/, '')
      const pos = ci.indexOf(`- name: ${check.step}`, at)
      expect(pos, `${check.step} after the previous step`).toBeGreaterThan(at)
      expect(ci.slice(pos, ci.indexOf('- name:', pos + 1))).toContain(`run: bun run ${name}`)
      expect(pkg.scripts[name]).toBe(`bun scripts/${check.script}`)
      expect(steps[2 + i]?.args).toEqual([join(REPO_ROOT, 'scripts', check.script)])
      at = pos
    }
  })

  it('gates run with pr mode and the base file, without the recorded-routes file; setup steps get the parent env', () => {
    const parent = {
      PATH: '/bin',
      PYREON_SIZE_MODE: 'local',
      PYREON_SIZE_ROUTES_OUT: '/x/routes.json',
    }
    for (const step of steps.slice(2)) {
      expect(stepEnv(parent, step)).toEqual({
        PATH: '/bin',
        PYREON_SIZE_MODE: 'pr',
        PYREON_SIZE_BASE: '/s/size-base.json',
      })
    }
    for (const step of steps.slice(0, 2)) expect(stepEnv(parent, step)).toEqual(parent)
    expect(parent.PYREON_SIZE_ROUTES_OUT).toBe('/x/routes.json')
  })

  it('every step leads its own process group, so a signal reaches every process it starts', () => {
    expect(steps).toHaveLength(5)
    for (const step of steps) expect(step.spawn).toEqual({ detached: true })
  })

  it('runStep for real: the step process is the leader of its own group', async () => {
    const r = await runStep({
      ...steps[0]!,
      cmd: 'sh',
      args: ['-c', 'echo $$ $(ps -o pgid= -p $$)'],
      env: { set: {}, unset: [] },
    })
    const [pid, pgid] = r.output.trim().split(/\s+/)
    expect(r.status).toBe(0)
    expect(pgid).toBe(pid)
  })

  it('parseArgs: defaults, --scratch, --verbose; an unknown flag is an error', () => {
    expect(parseArgs([]).verbose).toBe(false)
    expect(parseArgs(['--scratch=/a/b', '--verbose'])).toEqual({ scratch: '/a/b', verbose: true })
    expect(() => parseArgs(['--mode=main'])).toThrow(/unknown argument --mode=main/)
  })

  it('changed packages are the package directories, once each, sorted, markdown ignored', () => {
    expect(
      changedPackages([
        'packages/fundamentals/query/src/a.ts',
        'packages/core/core/src/h.ts',
        'packages/core/core/src/props.ts',
        'packages/core/router/README.md',
        'examples/x/src/a.ts',
        'bun.lock',
      ]),
    ).toEqual(['packages/core/core', 'packages/fundamentals/query'])
  })
})

describe('failure report', () => {
  // The lines come from the real verdict formatter, so a reworded message
  // breaks this test instead of silently dropping the byte counts.
  const output = (): string => {
    const { lines } = formatVerdicts(
      'bundle sizes',
      'pr',
      judgeFamily(
        'pr',
        [
          { id: '@pyreon/grew', size: 10300, ceiling: 50000 },
          { id: '@pyreon/over', size: 1100, ceiling: 1000 },
          { id: '@pyreon/fine', size: 500, ceiling: 1000 },
        ],
        {
          sizes: { '@pyreon/grew': 10000, '@pyreon/over': 1000, '@pyreon/fine': 500 },
          ceilings: { '@pyreon/grew': 50000, '@pyreon/over': 1000, '@pyreon/fine': 1000 },
        },
      ),
    )

    return lines.join('\n')
  }

  it('names each failing entry with the bytes over its allowance or ceiling, without the family total', () => {
    expect(failureSummary(output())).toEqual([
      '@pyreon/grew: +300 B (10000 → 10300 B), allowance 200 B, over the allowance by 100 B',
      '@pyreon/over: 1100 B, ceiling 1000 B, over the ceiling by 100 B (this change adds +100 B)',
    ])
  })

  it('keeps any other failure line as it is', () => {
    expect(failureSummary('  ✗ FAILED @pyreon/core::jsx: cannot resolve\n✓ fine')).toEqual([
      'FAILED @pyreon/core::jsx: cannot resolve',
    ])
  })
})
