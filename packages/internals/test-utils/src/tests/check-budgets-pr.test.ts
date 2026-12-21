/**
 * `scripts/check-budgets-pr.ts`: the local copy of CI's pull-request size
 * gates. The parts tested here need no build: which changes are judged, the
 * commands and environment it runs, and how a failure is reported. The
 * commands are also checked against `ci.yml`, so the local run cannot drift
 * from the steps it copies.
 */

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  changedPackages,
  CHECKS,
  checkEnv,
  failureSummary,
  parseArgs,
  planFor,
  sizeBaseArgs,
  uncommittedPaths,
  uncommittedRefusal,
} from '../../../../../scripts/check-budgets-pr'
import { formatVerdicts, judgeFamily } from '../../../../../scripts/size-budget-policy'

const REPO_ROOT = resolve(import.meta.dirname, '../../../../..')

describe('which changes are judged', () => {
  // A change can fail CI without moving a byte: a lowered ceiling, a new import
  // scenario, a change to the measuring code. None of these moves a built size,
  // so the gates must run whatever the changed paths are.
  const verdictOnly = [
    ['a lowered ceiling', 'scripts/size-budgets/packages/core.json'],
    ['a route ceiling', 'scripts/size-budgets/apps/ssr-showcase.json'],
    ['a new import scenario', 'scripts/import-budget-scenarios.ts'],
    ['the measuring code', 'scripts/check-bundle-budgets.ts'],
    ['the verdict rules', 'scripts/size-budget-policy.ts'],
    ['the route cells', 'scripts/verify-modes.ts'],
    ['nothing at all', ''],
  ] as const

  it.each(verdictOnly)('%s: every gate still runs', (_label, path) => {
    const { steps, note } = planFor(path === '' ? [] : [path])
    expect(steps).toEqual(['bootstrap', 'Prepare size base', ...CHECKS.map((c) => c.step)])
    expect(note).toMatch(/base is not rebuilt.*every gate still judges/)
  })

  it('a source change rebuilds the base and runs the same steps', () => {
    const { steps, note } = planFor(['packages/core/core/src/h.ts'])
    expect(steps).toEqual(['bootstrap', 'Prepare size base', ...CHECKS.map((c) => c.step)])
    expect(note).toMatch(/the base is rebuilt/)
  })

  it('why: a lowered ceiling fails pr mode with base sizes equal to the head (size-base wrote sizes: null)', () => {
    // The commit sets @pyreon/core's ceiling to 7000 below its measured 7575 B
    // and moves no byte, so size-base.ts records `sizes: null`.
    const verdicts = judgeFamily('pr', [{ id: '@pyreon/core', size: 7575, ceiling: 7000 }], {
      sizes: null,
      ceilings: { '@pyreon/core': 8000 },
    })
    expect(verdicts[0]?.fail).toBe(true)
    expect(failureSummary(formatVerdicts('bundle sizes', 'pr', verdicts).lines.join('\n'))).toEqual(
      ['@pyreon/core: 7575 B, ceiling 7000 B, over the ceiling by 575 B'],
    )
  })

  it('changed packages are the package directories, once each, sorted, markdown ignored', () => {
    expect(
      changedPackages([
        'packages/fundamentals/query/src/a.ts',
        'packages/core/core/src/h.ts',
        'packages/core/core/src/props.ts',
        'packages/core/router/README.md',
        'packages/core/router/CHANGELOG.md',
        'examples/x/src/a.ts',
        'bun.lock',
      ]),
    ).toEqual(['packages/core/core', 'packages/fundamentals/query'])
  })
})

describe('commands and environment match CI', () => {
  const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')

  it('Prepare size base: same script and flags as the CI step', () => {
    const args = sizeBaseArgs('abc123', '/s/size-base.json', '/s/size-base-tree')
    expect(args[0]).toBe(join(REPO_ROOT, 'scripts', 'size-base.ts'))
    expect(args.slice(1)).toEqual([
      '--ref=abc123',
      '--out=/s/size-base.json',
      '--dir=/s/size-base-tree',
    ])
    expect(ci).toContain(
      'bun scripts/size-base.ts --ref="$CI_BASE" --out="$RUNNER_TEMP/size-base.json" --dir="$RUNNER_TEMP/size-base-tree"',
    )
    expect(ci).toContain('echo "PYREON_SIZE_MODE=pr" >> "$GITHUB_ENV"')
    expect(ci).toContain('echo "PYREON_SIZE_BASE=$RUNNER_TEMP/size-base.json" >> "$GITHUB_ENV"')
  })

  it('the three checks are the CI steps, in CI order, running the same scripts', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>
    }
    let at = ci.indexOf('- name: Prepare size base')
    expect(at).toBeGreaterThan(-1)
    for (const check of CHECKS) {
      const name = check.script.replace(/\.ts$/, '')
      const step = ci.indexOf(`- name: ${check.step}`, at)
      expect(step, `${check.step} after the previous step`).toBeGreaterThan(at)
      expect(ci.slice(step, ci.indexOf('- name:', step + 1))).toContain(`run: bun run ${name}`)
      expect(pkg.scripts[name]).toBe(`bun scripts/${check.script}`)
      at = step
    }
  })

  it('checkEnv sets pr mode and the base, drops the recorded-routes file, keeps the rest', () => {
    const input = {
      PATH: '/bin',
      PYREON_SIZE_MODE: 'local',
      PYREON_SIZE_ROUTES_OUT: '/x/routes.json',
    }
    const env = checkEnv(input, '/s/size-base.json')
    expect(env).toEqual({
      PATH: '/bin',
      PYREON_SIZE_MODE: 'pr',
      PYREON_SIZE_BASE: '/s/size-base.json',
    })
    expect(input.PYREON_SIZE_ROUTES_OUT).toBe('/x/routes.json')
  })

  it('parseArgs: defaults, --scratch, --verbose; an unknown flag is an error', () => {
    expect(parseArgs([]).verbose).toBe(false)
    expect(parseArgs(['--scratch=/a/b', '--verbose'])).toEqual({ scratch: '/a/b', verbose: true })
    expect(() => parseArgs(['--mode=main'])).toThrow(/unknown argument --mode=main/)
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

describe('uncommitted changes', () => {
  it('reads the paths of git status --porcelain, renames by their new path', () => {
    expect(
      uncommittedPaths(' M packages/core/core/src/h.ts\n?? scripts/x.ts\nR  a.ts -> b.ts\n'),
    ).toEqual(['packages/core/core/src/h.ts', 'scripts/x.ts', 'b.ts'])
  })

  it('a clean tree runs', () => {
    expect(uncommittedRefusal([])).toBeUndefined()
  })

  it('any uncommitted path refuses the run and says HEAD would be judged without it', () => {
    const msg = uncommittedRefusal(['scripts/size-budgets/packages/core.json'])
    expect(msg).toMatch(
      /^✗ not judged: uncommitted changes \(scripts\/size-budgets\/packages\/core\.json\)/,
    )
    expect(msg).toMatch(/judges HEAD, and those changes would not be measured/)
  })
})
