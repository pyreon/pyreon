import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  DOCS_SHARDS,
  DOCS_UMBRELLA_SCRIPT,
  e2eReachableScripts,
  forcesFullRun,
  selectSuites,
  SUITES,
} from '../../../../../scripts/e2e-affected'

/**
 * Tests for the e2e suite selector (`scripts/e2e-affected.ts`).
 *
 * **Why this matters**: this script decides which e2e suites a PR runs in
 * the `e2e-suite` matrix (PR #603). A false-NEGATIVE — skipping a suite
 * that would have caught a regression — ships a real bug unblocked, so the
 * selection logic is load-bearing and must be unit-covered, not only
 * sanity-checked via the CLI (the "no subprocess-tested scripts" rule:
 * the script exposes a PURE `selectSuites(changed, {all})` exactly so the
 * policy can be asserted directly, with the git/IO/arg layer kept thin in
 * `main()`).
 *
 * Contract pinned here:
 *  - `all` flag → every suite (push:main / merge_group never narrows).
 *  - `changed === null` (diff couldn't be computed) → every suite (safe).
 *  - `changed === []` (nothing changed) → none (docs-only PR = green skip).
 *  - any `forcesFullRun` path → every suite (broad/unknowable radius).
 *  - otherwise → exactly the suites whose `triggers` prefix-match a
 *    changed path; generous supersets are fine, gaps are bugs.
 */

describe('selectSuites', () => {
  it('all=true → every suite (push:main / merge_group never narrows)', () => {
    expect(selectSuites(['examples/fixtures/playground/x.ts'], { all: true })).toEqual(
      SUITES,
    )
    // all wins even over an otherwise-empty / null change set
    expect(selectSuites([], { all: true })).toEqual(SUITES)
    expect(selectSuites(null, { all: true })).toEqual(SUITES)
  })

  it('changed=null (diff failed: shallow clone / bad base) → every suite (safe)', () => {
    expect(selectSuites(null)).toEqual(SUITES)
  })

  it('changed=[] (nothing changed: docs-only PR) → no suites (green skip)', () => {
    expect(selectSuites([])).toEqual([])
  })

  it('a ui-core change selects the cssvars dogfood suite', () => {
    const names = selectSuites(['packages/ui-system/ui-core/src/config.ts']).map((x) => x.name)
    expect(names).toContain('cssvars')
  })

  it('a cssvars-bench / spec change selects the cssvars suite', () => {
    expect(selectSuites(['examples/fixtures/cssvars/src/main.tsx']).map((x) => x.name)).toContain(
      'cssvars',
    )
    expect(selectSuites(['e2e/cssvars-showcase.spec.ts']).map((x) => x.name)).toContain('cssvars')
  })

  it('forcesFullRun path → every suite', () => {
    for (const broad of [
      'bun.lock',
      'package.json',
      'tsconfig.json',
      'tsconfig.base.json',
      'vitest.setup.ts',
      '.bun-version',
      '.github/workflows/ci.yml',
      '.github/actions/setup-pyreon/action.yml',
      'scripts/e2e-affected.ts',
      'playwright.config.ts',
      'e2e-configs/zero-hmr.config.ts',
      'packages/core/reactivity/src/signal.ts',
      'packages/core/core/src/h.ts',
      'packages/core/runtime-dom/src/mount.ts',
      'packages/core/compiler/src/jsx.ts',
      'packages/tools/vite-plugin/src/index.ts',
    ]) {
      expect(forcesFullRun(broad)).toBe(true)
      // even mixed with an otherwise-narrow change, the broad file wins
      expect(
        selectSuites([broad, 'examples/fixtures/playground/only.ts']),
      ).toEqual(SUITES)
    }
  })

  it('forcesFullRun is NOT triggered by ordinary example / leaf-package files', () => {
    for (const narrow of [
      'examples/fixtures/playground/src/App.tsx',
      'examples/fixtures/ssr-showcase/src/routes/index.tsx',
      'packages/fundamentals/flow/src/flow.ts',
      'e2e/zero-hmr.spec.ts',
      'README.md',
      'docs/src/content/docs/index.md',
    ]) {
      expect(forcesFullRun(narrow)).toBe(false)
    }
  })

  // The budget DATA files: 83 of a week's 124 full-suite pushes were forced by
  // these alone. Only the budget gates read them, so they must not force a
  // full run — while every OTHER scripts/ file still does, and a budget file
  // riding along with real code still gets that code's suites.
  it('budget data files do not force a full run; other scripts/ files still do', () => {
    expect(forcesFullRun('scripts/size-budgets/packages/core.json')).toBe(false)
    expect(forcesFullRun('scripts/size-budgets/apps/ssr-showcase.json')).toBe(false)
    expect(forcesFullRun('scripts/check-bundle-budgets.ts')).toBe(true)
    expect(forcesFullRun('scripts/serve-ssg.ts')).toBe(true)
    expect(selectSuites(['scripts/size-budgets/packages/core.json', 'scripts/size-budgets/apps/ssr-showcase.json'])).toEqual([])
    const withCode = selectSuites(['scripts/size-budgets/packages/core.json', 'examples/fixtures/ssr-showcase/src/routes/index.tsx'])
    expect(withCode.length).toBeGreaterThan(0)
    expect(withCode.length).toBeLessThan(SUITES.length)
  })

  it('narrow example-only change → only the suites that exercise it', () => {
    // app-showcase touches flow + dnd only
    const r = selectSuites(['examples/app-showcase/src/main.tsx'])
    expect(r.map((s) => s.name).sort()).toEqual(['app-showcase'])
  })

  it('compat-layer change → compat suite (and nothing unrelated)', () => {
    const r = selectSuites(['packages/tools/react-compat/src/jsx-runtime.ts'])
    expect(r.map((s) => s.name)).toEqual(['compat'])
  })

  it('url-state, table, query, validate and the fixture → the suite of the list page', () => {
    for (const changed of [
      'packages/fundamentals/url-state/src/store.ts',
      'packages/fundamentals/table/src/controlled.ts',
      'packages/fundamentals/query/src/use-query.ts',
      'packages/fundamentals/validate/src/index.ts',
      'examples/fixtures/orders-page/src/orders.ts',
    ]) {
      expect(selectSuites([changed]).map((s) => s.name), changed).toContain('orders-page')
    }
  })

  it('ssr-showcase example change → the ssr/i18n/hmr family (its real blast radius)', () => {
    const names = selectSuites([
      'examples/fixtures/ssr-showcase/src/routes/about.tsx',
    ]).map((s) => s.name)
    // core (playground+ssr-showcase+fundamentals), ssg-subpath, ssg-i18n,
    // ssg-i18n-prefix, zero-hmr all boot ssr-showcase.
    expect(names).toEqual(
      expect.arrayContaining([
        'core',
        'ssg-subpath',
        'ssg-i18n',
        'ssg-i18n-prefix',
        'zero-hmr',
      ]),
    )
    // ...but NOT the unrelated ones.
    expect(names).not.toContain('compat')
    expect(names).not.toContain('app-showcase')
  })

  it('docs PROSE-only change set → no suites', () => {
    // A markdown content edit stays free — 209 doc pages, and booting a
    // browser suite for a typo is how a suite ends up disabled again.
    expect(
      selectSuites(['docs/src/content/docs/zero.md', 'README.md', 'CLAUDE.md']),
    ).toEqual([])
  })

  it('a docs SITE-code change selects the docs suite', () => {
    // The site had no registered suite at all until the search overlay was
    // found dead in a real browser: `test:e2e:docs` and its config existed and
    // nothing ever ran them. Lock the registration, not just the script.
    expect(selectSuites(['docs/src/components/Header.tsx']).map((s) => s.name)).toContain('docs-1')
    expect(selectSuites(['docs/src/routes/_layout.tsx']).map((s) => s.name)).toContain('docs-1')
    // The marketing site, the docs shell, their stylesheets and the site specs
    // are site code too: their budgets and contrast checks live in this suite.
    for (const f of ['docs/src/site/kit/cards.tsx', 'docs/src/docs-ui/toc.tsx', 'docs/src/styles/docs-v3.css', 'docs/src/blog/views/prose.ts', 'e2e/site-home.spec.ts', 'e2e-configs/docs.config.ts']) {
      expect(selectSuites([f]).map((s) => s.name), f).toContain('docs-1')
    }
  })

  it('a compiler change selects the docs suite', () => {
    // The site is BUILT by the compiler; that is exactly how search broke.
    expect(selectSuites(['packages/core/compiler/src/jsx.ts']).map((s) => s.name)).toContain('docs-1')
  })

  it('every suite is uniquely named and maps to a test:e2e* script', () => {
    const names = SUITES.map((s) => s.name)
    expect(new Set(names).size).toBe(names.length)
    for (const s of SUITES) {
      expect(s.script === 'test:e2e' || s.script.startsWith('test:e2e:')).toBe(
        true,
      )
      expect(s.triggers.length).toBeGreaterThan(0)
    }
  })

  // SUITES is the ONLY thing CI selects from: ci.yml resolves the matrix via
  // `e2e-affected.ts --scripts-for`, and even `all: true` returns SUITES. So a
  // `test:e2e:*` script that exists, has a playwright config, and has a spec is
  // STILL never run by anyone unless it is also registered here.
  //
  // The shape above is the list -> reality direction (every suite names a
  // well-formed script). It cannot see the reverse, and the reverse is what
  // actually happened: `test:e2e:native-tasks-web` shipped with a config, a
  // root script and an 11.9 KB spec while both its siblings were registered
  // and it was not, so its three tests ran nowhere. A list checked in one
  // direction is the silent-hole shape this repo keeps re-finding.
  describe('the registry is TOTAL over the root test:e2e* scripts', () => {
    const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..')
    const scripts = Object.keys(
      (
        JSON.parse(
          readFileSync(join(REPO_ROOT, 'package.json'), 'utf-8'),
        ) as { scripts: Record<string, string> }
      ).scripts,
    ).filter((k) => k === 'test:e2e' || k.startsWith('test:e2e:'))

    it('finds the root scripts at all (guards the path above)', () => {
      expect(scripts.length).toBeGreaterThan(10)
    })

    it('every root test:e2e* script is registered as a suite', () => {
      // The docs umbrella script runs every docs shard at once, for local use;
      // CI runs it as the shards, which are registered.
      const registered = new Set([...SUITES.map((s) => s.script), DOCS_UMBRELLA_SCRIPT])
      const orphans = scripts.filter((s) => !registered.has(s))
      expect(
        orphans,
        `these e2e scripts exist but no SUITES entry selects them, so CI never runs them: ${orphans.join(', ')}`,
      ).toEqual([])
    })

    it('every suite names a script that actually exists', () => {
      const ghosts = SUITES.map((s) => s.script).filter(
        (s) => !scripts.includes(s),
      )
      expect(
        ghosts,
        `these SUITES entries name a root script that does not exist, so the cell would fail at run time: ${ghosts.join(', ')}`,
      ).toEqual([])
    })
  })
})

// ── `scripts/` forces the full set only when e2e can reach it ──────────────
// Every native PR updates the native emit golden file under `scripts/`, and
// the blanket rule ran all 31 web suites for it (9 of 12 open PRs on
// 2026-11-02). The reachable set is DERIVED from the e2e entry points.
describe('e2eReachableScripts', () => {
  const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..')
  const reach = e2eReachableScripts(REPO_ROOT)

  it('reaches the scripts e2e actually runs', () => {
    for (const p of [
      'scripts/bootstrap.ts',
      'scripts/e2e-affected.ts',
      'scripts/changed-files.ts',
      'scripts/serve-ssg.ts',
      'scripts/install-playwright.sh',
    ]) {
      expect(reach.has(p), p).toBe(true)
    }
  })

  it('does not reach CI gate scripts or their data', () => {
    for (const p of [
      'scripts/native-golden.json',
      'scripts/check-native-golden.ts',
      'scripts/check-agp-gradle-lockstep.ts',
      'scripts/check-cache-key-sync.ts',
    ]) {
      expect(reach.has(p), p).toBe(false)
    }
  })

  it('a reachable script still forces every suite; an unreachable one does not', () => {
    expect(forcesFullRun('scripts/serve-ssg.ts', reach)).toBe(true)
    expect(forcesFullRun('scripts/native-golden.json', reach)).toBe(false)
    expect(
      selectSuites(['scripts/native-golden.json', 'packages/native/compiler/src/emit-swift.ts'], {
        e2eScripts: reach,
      }).length,
    ).toBeLessThan(SUITES.length)
  })

  it('without the derived set every scripts/ file stays conservative', () => {
    expect(forcesFullRun('scripts/native-golden.json')).toBe(true)
  })
})

describe('workflow files', () => {
  it('only ci.yml forces every suite — other workflows cannot change a suite', () => {
    expect(forcesFullRun('.github/workflows/ci.yml')).toBe(true)
    expect(forcesFullRun('.github/workflows/codeql.yml')).toBe(false)
    expect(forcesFullRun('.github/workflows/release.yml')).toBe(false)
  })
})

// The docs suite runs as DOCS_SHARDS Playwright shards, one matrix item each.
// A shard that is never selected, or a script that runs the wrong slice, is a
// third of pyreon.dev's browser tests silently not running on a PR.
describe('the docs suite shards', () => {
  const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..')
  const scripts = (
    JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf-8')) as { scripts: Record<string, string> }
  ).scripts
  const shards = SUITES.filter((s) => /^docs-\d+$/.test(s.name))

  it('are exactly docs-1 … docs-N, and no unsharded docs suite remains', () => {
    expect(DOCS_SHARDS).toBeGreaterThanOrEqual(2)
    expect(shards.map((s) => s.name)).toEqual(Array.from({ length: DOCS_SHARDS }, (_, i) => `docs-${i + 1}`))
    expect(SUITES.some((s) => s.name === 'docs')).toBe(false)
  })

  it('each runs the docs config with its own --shard=k/N, and the umbrella runs the whole config', () => {
    const umbrella = scripts[DOCS_UMBRELLA_SCRIPT]
    expect(umbrella).toBe('bunx playwright test --config=e2e-configs/docs.config.ts')
    shards.forEach((s, i) => {
      expect(scripts[s.script], s.script).toBe(`${umbrella} --shard=${i + 1}/${DOCS_SHARDS}`)
    })
  })

  it('are always selected together, by the same triggers', () => {
    for (const s of shards) expect(s.triggers).toEqual(shards[0]!.triggers)
    for (const files of [['docs/src/site/kit/cards.tsx'], ['packages/core/compiler/src/jsx.ts'], ['e2e/site-home.spec.ts']]) {
      const names = selectSuites(files).map((s) => s.name)
      for (const s of shards) expect(names, files[0]).toContain(s.name)
    }
  })
})
