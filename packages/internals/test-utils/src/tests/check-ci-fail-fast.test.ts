// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import {
  findCiFailFastViolations,
  findCiSchedulingViolations,
  findCoverageConcurrencyViolations,
  findDiffBaseViolations,
  findNativeCacheSnapshotViolations,
  parseJobBlocks,
} from '../../../../../scripts/check-ci-fail-fast'

const expensive = [
  'typecheck-cell',
  'test-cell',
  'e2e-suite',
  'scaffold-smoke-cell',
  'build',
  'test-browser',
  'release-build',
  'bootstrap-exit-codes',
]

describe('full coverage concurrency', () => {
  const ci = readFileSync(
    new URL('../../../../../.github/workflows/ci-main.yml', import.meta.url),
    'utf8',
  )
  it('cancels superseded PR coverage while preserving running main coverage', () => {
    expect(findCoverageConcurrencyViolations(ci)).toEqual([])
  })
  it.each(['true', 'false', "${{ github.event_name == 'pull_request' }}"])(
    'rejects unconditional or ambiguous cancellation: %s',
    (condition) => {
      expect(
        findCoverageConcurrencyViolations(
          ci.replace(/^ {2}cancel-in-progress:.*$/m, `  cancel-in-progress: ${condition}`),
        ),
      ).toHaveLength(1)
    },
  )
  it('rejects per-run groups that let obsolete PRs occupy separate lanes', () => {
    expect(
      findCoverageConcurrencyViolations(
        ci.replace('ci-main-${{ github.ref }}', 'ci-main-${{ github.run_id }}'),
      ),
    ).toHaveLength(1)
  })
})

const workflow = (overrides: Record<string, string> = {}) => `jobs:
${expensive
  .map(
    (name) => `  ${name}:
${
  overrides[name] ??
  `    needs: [install, fast-gates]
    if: \${{ needs.install.result == 'success' && needs.fast-gates.result == 'success' }}
${name.includes('cell') || name === 'e2e-suite' ? '    strategy:\n      fail-fast: true\n' : ''}`
}`,
  )
  .join('\n')}
  fast-gates:
${overrides['fast-gates'] ?? '    runs-on: ubuntu-latest\n'}
  test:
    needs: [install, fast-gates, typecheck-cell, test-cell, e2e-suite, scaffold-smoke-cell]
    if: !cancelled()
  contract-markers:
    first failing category: $category
    e2e suite failed::$suite
    scaffold-smoke.ts --fail-fast $MEMBERS
`

describe('parseJobBlocks', () => {
  it('reads only two-space jobs under jobs', () => {
    expect(
      parseJobBlocks(
        'on:\n  push:\njobs:\n  a-job:\n    runs-on: ubuntu\n  next:\n    timeout-minutes: 1\npermissions:\n  contents: read',
      ).map((j) => j.name),
    ).toEqual(['a-job', 'next'])
  })
})

describe('native cache snapshot wiring', () => {
  it('runs every runtime verifier against the archived store and bypasses it on nightly runs', () => {
    const ci = readFileSync(
      new URL('../../../../../.github/workflows/native-validate.yml', import.meta.url),
      'utf8',
    )
    const verifiers = parseJobBlocks(ci).flatMap((job) =>
      job.body
        .split(/(?=^ {6}- name:)/m)
        .filter((step) =>
          /run: bun scripts\/check-native-cosource\.ts|bun run --filter='@pyreon\/native-\*-kotlin' test/.test(
            step,
          ),
        ),
    )
    expect(verifiers).toHaveLength(3)
    for (const step of verifiers) {
      expect(step).toContain(
        'PYREON_VALIDATE_CACHE_DIR: ${{ github.workspace }}/.cache/pyreon-native-validate',
      )
      expect(step).toContain(
        "PYREON_VALIDATE_NO_CACHE: ${{ github.event_name == 'schedule' && '1' || '0' }}",
      )
    }
  })

  for (const file of ['ci.yml', 'ci-main.yml', 'native-validate.yml']) {
    const ci = readFileSync(
      new URL(`../../../../../.github/workflows/${file}`, import.meta.url),
      'utf8',
    )
    it(`accepts snapshot/restore wiring in ${file}`, () => {
      expect(findNativeCacheSnapshotViolations(ci)).toEqual([])
    })
    it(`rejects live-directory archiving and missing/conditional snapshots in ${file}`, () => {
      expect(
        findNativeCacheSnapshotViolations(
          ci.replace(
            'path: .cache/pyreon-native-validate-archive',
            'path: .cache/pyreon-native-validate',
          ),
        ).length,
      ).toBeGreaterThan(0)
      expect(
        findNativeCacheSnapshotViolations(
          ci.replaceAll('snapshot-native-verdict-cache.ts', 'missing-snapshot.ts'),
        ).length,
      ).toBeGreaterThan(0)
      expect(
        findNativeCacheSnapshotViolations(ci.replaceAll('if: always()', 'if: success()')).length,
      ).toBeGreaterThan(0)
    })
  }
})

describe("native-validate restores the default branch store AND the ref's own", () => {
  const workflow = readFileSync(
    new URL('../../../../../.github/workflows/native-validate.yml', import.meta.url),
    'utf8',
  )
  const MERGE =
    'run: bun scripts/snapshot-native-verdict-cache.ts .cache/pyreon-native-validate-archive .cache/pyreon-native-validate --merge\n'

  it('rejects a second restore whose hydrate would replace the first store', () => {
    expect(workflow.split(MERGE)).toHaveLength(3) // one per validate job
    const replaced = findNativeCacheSnapshotViolations(
      workflow.replaceAll(MERGE, MERGE.replace(' --merge', '')),
    )
    expect(replaced).toEqual([
      'validate: a second native cache restore must hydrate with --merge, or it discards the first store',
      'validate-swift-typecheck: a second native cache restore must hydrate with --merge, or it discards the first store',
    ])
  })

  it('rejects --merge on the only restore of a job (nothing to merge into means a wiring mistake)', () => {
    const single = [
      'jobs:',
      '  one:',
      '    steps:',
      '      - uses: actions/cache/restore@v6',
      '        with:',
      '          path: .cache/pyreon-native-validate-archive',
      '          key: native-verdicts-ci-x',
      `      - ${MERGE}`,
    ].join('\n')
    expect(findNativeCacheSnapshotViolations(single)).toEqual([
      'one: native cache restore must use a matching immutable snapshot step',
    ])
    expect(findNativeCacheSnapshotViolations(single.replace(' --merge', ''))).toEqual([])
  })

  // Actions searches the CURRENT ref's caches before the default branch's, so
  // the two lineages must not share a prefix: a `validate-` prefix that also
  // matched a pull request's own store would never reach main's.
  it('each job reads main through a prefix only main writes, then its own lineage, and saves by ref', () => {
    const base =
      'native-verdicts-ci-${{ runner.os }}-validate-swift${{ env.SWIFT_VERSION }}-kotlin${{ env.KOTLIN_VERSION }}-'
    const own =
      'native-verdicts-ci-${{ runner.os }}-${{ env.VERDICT_LINEAGE }}-swift${{ env.SWIFT_VERSION }}-kotlin${{ env.KOTLIN_VERSION }}-'
    const saved =
      'native-verdicts-ci-${{ runner.os }}-${{ env.VERDICT_LINEAGE }}-swift${{ env.SWIFT_VERSION }}-kotlin${{ env.KOTLIN_VERSION }}-${{ github.run_id }}'
    expect(workflow).toContain(
      "VERDICT_LINEAGE: ${{ github.ref == 'refs/heads/main' && 'validate' || 'validate-branch' }}",
    )
    // The lineage names themselves, as they expand in a key.
    const expand = (lineage: string) => base.replace('-validate-', `-${lineage}-`)
    expect(expand('validate-branch').startsWith(expand('validate'))).toBe(false)
    expect(expand('validate').startsWith(expand('validate-branch'))).toBe(false)
    expect(saved).toBe(`${own}\${{ github.run_id }}`)
    for (const name of ['validate', 'validate-swift-typecheck']) {
      const job = parseJobBlocks(workflow).find((j) => j.name === name)!
      const keyed = job.body
        .split(/^ {6}- /m)
        .filter((step) => /^\s+key:\s*native-verdicts-ci-/m.test(step))
      expect(keyed).toHaveLength(3)
      const [fromMain, fromSelf, save] = keyed as [string, string, string]
      expect(fromMain).toContain(`restore-keys: |\n            ${base}\n`)
      expect(fromMain).toContain("if: github.event_name != 'schedule'\n")
      expect(fromSelf).toContain(`restore-keys: |\n            ${own}\n`)
      expect(fromSelf).toContain(
        "if: github.event_name != 'schedule' && github.ref != 'refs/heads/main'\n",
      )
      expect(save).toContain('uses: actions/cache/save@')
      expect(save).toContain(`key: ${saved}\n`)
    }
  })
})

describe('diff base: every selector reads scripts/diff-base.ts', () => {
  const dir = new URL('../../../../../.github/workflows/', import.meta.url)
  const read = (file: string) => readFileSync(new URL(file, dir), 'utf8')
  const ci = read('ci.yml')
  const resolveStep =
    "      - name: Resolve the diff base\n        if: github.event_name == 'pull_request'\n        run: bun scripts/diff-base.ts --github-env\n"

  it('accepts every real workflow', () => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
      expect(findDiffBaseViolations(read(file), file), file).toEqual([])
    }
  })

  it("rejects the event's stale base.sha set workflow-wide (#4776)", () => {
    const stale = ci.replace(
      'env:\n  BOOTSTRAP_KEY',
      'env:\n  CI_BASE: ${{ github.event.pull_request.base.sha }}\n  BOOTSTRAP_KEY',
    )
    expect(findDiffBaseViolations(stale, 'ci.yml')).toEqual([
      'ci.yml: diff base from github.event.pull_request.base.sha; use scripts/diff-base.ts',
      'ci.yml: CI_BASE must be exported per job by scripts/diff-base.ts, not set workflow-wide',
    ])
  })

  it('rejects a hand-written HEAD^1 and a three-dot diff against a fetched origin/<base>', () => {
    expect(findDiffBaseViolations(ci.replace('--ref="$CI_BASE"', "--ref='HEAD^1'"), 'ci.yml')).toEqual([
      'ci.yml: diff base from a literal HEAD^1 / HEAD~1; use scripts/diff-base.ts',
    ])
    const native = read('native-device.yml').replace(
      'FILES=$(bun scripts/diff-base.ts --files)',
      'FILES=$(git diff --name-only "origin/${BASE_REF}...HEAD")',
    )
    expect(findDiffBaseViolations(native, 'native-device.yml')).toEqual([
      'native-device.yml: diff base from a three-dot diff against a fetched origin/<base>; use scripts/diff-base.ts',
    ])
  })

  it('rejects a job that reads CI_BASE without the resolve step, or resolves on a depth-1 checkout', () => {
    expect(ci).toContain(resolveStep)
    expect(findDiffBaseViolations(ci.replace(resolveStep, ''), 'ci.yml')).toEqual([
      'ci.yml: install reads CI_BASE without running `bun scripts/diff-base.ts --github-env` first',
    ])
    expect(
      findDiffBaseViolations(ci.replace('fetch-depth: 2 # the advisory', 'fetch-depth: 1 # the advisory'), 'ci.yml'),
    ).toEqual([
      'ci.yml: release-build calls scripts/diff-base.ts on a checkout without its parents (fetch-depth 1); set fetch-depth: 2 or 0',
    ])
  })
})

describe('scheduling invariants', () => {
  const ci = readFileSync(
    new URL('../../../../../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  )
  const setup = readFileSync(
    new URL('../../../../../.github/actions/setup-pyreon/action.yml', import.meta.url),
    'utf8',
  )

  it('accepts the real workflow and composite action', () => {
    expect(findCiSchedulingViolations(ci, setup)).toEqual([])
  })

  it('rejects a mismatched workload profile', () => {
    expect(
      findCiSchedulingViolations(ci.replace('--profile=e2e', '--profile=test'), setup),
    ).toContain('missing workload-specific batching: --profile=e2e')
  })

  it('rejects stale-tree downloads and cache ownership tied to batch names', () => {
    expect(
      findCiSchedulingViolations(ci, `${setup}\n        restore-keys: node-modules-Linux-bun-`),
    ).toContain('node_modules must not download a stale prefix tree that fallback discards')
    expect(
      findCiSchedulingViolations(
        ci.replace(
          "if: contains(matrix.members, 'native-rest')",
          "if: startsWith(matrix.name, 'native')",
        ),
        setup,
      ),
    ).toContain('native-rest cache ownership must follow membership, not batch name')
  })

  describe('the checkout of Install', () => {
    const message =
      'Install must stop a hanging checkout at its own limit and try it once more, with the same inputs'
    const start = ci.indexOf('      - name: Checkout\n        id: checkout\n')
    const end = ci.indexOf('      - ', ci.indexOf('      - name: Checkout, second try\n') + 1)
    const both = ci.slice(start, end)
    const second = both.slice(both.indexOf('      - name: Checkout, second try\n'))
    const first = both.slice(0, both.length - second.length)
    const violations = (steps: string) =>
      findCiSchedulingViolations(ci.slice(0, start) + steps + ci.slice(end), setup)

    it('reads the two steps from the real workflow', () => {
      expect(start).toBeGreaterThan(0)
      expect(both.match(/uses: actions\/checkout@/g)).toHaveLength(2)
      expect(violations(both)).toEqual([])
    })

    it.each([
      ['no second try', first],
      ['no limit on the first', first.replace('        timeout-minutes: 3\n', '') + second],
      ['no limit on the second', first + second.replace('        timeout-minutes: 3\n', '')],
      ['a limit as long as the job', both.replaceAll('timeout-minutes: 3', 'timeout-minutes: 15')],
      ['a first try that ends the job', both.replace('        continue-on-error: true\n', '')],
      [
        'a second try that may fail',
        first + second.replace('        timeout-minutes: 3\n', '        continue-on-error: true\n        timeout-minutes: 3\n'),
      ],
      ['a second try that runs every time', both.replace("        if: steps.checkout.outcome != 'success'\n", '')],
      ['a second try with less history', first + second.replace('fetch-depth: 0', 'fetch-depth: 2')],
      ['a second try with another version', first + second.replace(/checkout@\w+/, 'checkout@v7')],
    ])('rejects %s', (_, steps) => {
      expect(steps).not.toBe(both)
      expect(violations(steps)).toContain(message)
    })
  })

  it('requires the scheduler result payload', () => {
    expect(
      findCiSchedulingViolations(ci.replace('NEEDS_JSON: ${{ toJSON(needs) }}', ''), setup),
    ).toContain('Test must validate scheduler results and selection outputs')
  })

  it('requires restored libraries before skipping scaffold bootstrap', () => {
    const missingSkip = ci.replace("          PYREON_BOOTSTRAP_SKIP: '1'", '')
    expect(findCiSchedulingViolations(missingSkip, setup)).toContain(
      'scaffold must restore lib/ once and skip rebuilding it for temporary workspaces',
    )
    const missingLib = ci.replace(
      '      # A scaffolded app',
      "        with:\n          restore-bootstrap: 'false'\n      # A scaffolded app",
    )
    expect(findCiSchedulingViolations(missingLib, setup)).toContain(
      'scaffold must restore lib/ once and skip rebuilding it for temporary workspaces',
    )
  })
})

describe('findCiFailFastViolations', () => {
  const aggregate = "if (name === 'Fast Gates') return 'preflight'"

  it('accepts the staged fail-fast contract', () => {
    expect(findCiFailFastViolations(workflow(), aggregate)).toEqual([])
  })

  it('accepts cancellation-aware verdicts in the real workflow', () => {
    const ci = readFileSync(
      new URL('../../../../../.github/workflows/ci.yml', import.meta.url),
      'utf8',
    )
    expect(findCiFailFastViolations(ci, aggregate)).toEqual([])
  })

  it('rejects a final verdict that survives cancellation or skips failed prerequisites', () => {
    for (const condition of ['always()', 'success()', '!cancelled() && success()']) {
      const bad = workflow().replace('if: !cancelled()\n', `if: ${condition}\n`)
      expect(findCiFailFastViolations(bad, aggregate)).toContain(
        'Test aggregate must run after failed prerequisites and respect workflow cancellation',
      )
    }
  })

  it('rejects a Fast Gates that waits for Install (an extra queue round)', () => {
    for (const shape of [
      "    needs: install\n    if: !cancelled() && needs.install.result == 'success'\n",
      '    needs: install\n',
      "    if: github.event_name != 'merge_group'\n",
    ]) {
      expect(findCiFailFastViolations(workflow({ 'fast-gates': shape }), aggregate)).toContain(
        'Fast Gates must not wait for Install: it runs at level 1, beside it (no needs:, no if:)',
      )
    }
  })

  it('rejects an expensive job that bypasses preflight', () => {
    const bad = workflow({
      build: "    needs: install\n    if: ${{ needs.install.result == 'success' }}\n",
    })
    expect(findCiFailFastViolations(bad, aggregate)).toContain(
      'build: must need [install, fast-gates]',
    )
    expect(findCiFailFastViolations(bad, aggregate)).toContain(
      'build: must require Fast Gates success',
    )
  })

  it('rejects non-fail-fast matrices and an aggregate that ignores preflight', () => {
    const bad = workflow({
      'e2e-suite':
        "    needs: [install, fast-gates]\n    if: ${{ needs.install.result == 'success' && needs.fast-gates.result == 'success' }}\n    strategy:\n      fail-fast: false\n",
    })
    expect(findCiFailFastViolations(bad, '')).toContain(
      'e2e-suite: matrix must use fail-fast: true',
    )
    expect(findCiFailFastViolations(bad, '')).toContain(
      'Test aggregate must wait for and validate Fast Gates',
    )
  })

  it('rejects a workflow that continues sequential batches after a failure', () => {
    const bad = workflow().replace(
      'scaffold-smoke.ts --fail-fast $MEMBERS',
      'scaffold-smoke.ts $MEMBERS',
    )
    expect(findCiFailFastViolations(bad, aggregate)).toContain(
      'missing within-cell fail-fast contract: scaffold-smoke.ts --fail-fast $MEMBERS',
    )
  })

  it('rejects an aggregate that occupies a runner while matrices execute', () => {
    const bad = workflow().replace(
      'needs: [install, fast-gates, typecheck-cell, test-cell, e2e-suite, scaffold-smoke-cell]',
      'needs: install',
    )
    expect(findCiFailFastViolations(bad, aggregate)).toContain(
      'Test aggregate must not occupy a runner while matrices execute',
    )
  })
})
