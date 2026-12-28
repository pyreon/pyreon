import { defineNodeConfig } from '@pyreon/vitest-config'
import { compiledFixtures } from './src/tests/compiled-fixtures-plugin'

export default defineNodeConfig({
  category: 'core',
  environment: 'happy-dom',
  excludeBrowserTests: true,
  // Branch threshold at 86% (post real-test coverage hardening). Lowered
  // from 88 to honest measurement (currently 86.43%). Coverage drifted as
  // template.ts (29 uncov), nodes.ts (27 uncov), hydrate.ts (25 uncov), and
  // mount.ts (22 uncov) gained branches from new features without matching
  // test additions. Structurally uncoverable arms include:
  // - transition.ts: 6 `if (safetyTimer !== null)` false branches (timing
  //   sequence not achievable in happy-dom)
  // - hydrate.ts: NativeItem path requires compiler-emitted _tpl() templates
  // - nodes.ts: keyed diff !entry path requires specific LIS reorder pattern
  // - template.ts: many compiler-emitted fast paths only reachable via
  //   real compiled JSX, exercised by real-Chromium e2e
  // Real-test coverage for props.ts (29 tests in branch-coverage-real.test.ts
  // covering event handler edge cases, innerHTML/dangerouslySetInnerHTML,
  // class/style normalization, URL-safety guards, boolean/null/custom-element
  // dispatch) lifted from 86.03% → 86.43%. Then branch-coverage-real-2.test.ts
  // (16 Transition/TransitionGroup/KeepAlive component tests) +
  // branch-coverage-prod-mode.test.ts (12 NODE_ENV='production' tests for
  // runtime/props dev-gates) lifted further to 86.88%.
  // The remaining uncov in template/nodes/hydrate/mount is covered by
  // Playwright in real Chromium.
  // Statements re-baselined 95 → 93 (measured 93.98 at the 2026-07
  // coverage-gate restoration; the Coverage (Full) gate had been red on every
  // main run — a red-on-arrival threshold detects nothing). The statement
  // drift came from dev-only/browser-only feature waves: devtools.ts
  // reactive-overlay + DOM→signal picker machinery (covered by
  // e2e/reactive-overlay.spec.ts in real Chromium), hydrate.ts parity-fuzz
  // recovery arms, binding-registry.ts. Aspiration stays 95 — raise back in
  // lockstep as targeted tests land (BELOW_FLOOR_EXEMPTIONS entry in
  // scripts/check-coverage.ts mirrors these numbers).
  // Ratcheted 93 → 94 stmts / 94 → 95 lines (measured 94.59 / 95.96) after the
  // props.ts reactive getter-descriptor + applySelectValueProp + applyAttrProp
  // aria-boolean paths and binding-registry.ts no-doc / stale-graph-node guards
  // gained behavioral tests. Branches stay 86 (measured 86.61 — the residual is
  // the compiler-emitted / timing arms covered only by real-Chromium e2e).
  // Ratcheted 92/94/83 -> 97/98/92 (measured 97.43 / 98.11 / 92.03) by the
  // 92%+ campaign, across two passes.
  //
  // The first pass went at the hydration machinery, which is where this
  // package's silent failures live: the row-plan bail contract on its VNODE
  // side (a plan compiled from row 0 replayed over rows whose vnodes differ),
  // the compiled template adopt verifier's marker scanning and its rows-2..N
  // plan replay, mismatch recovery, async-component hydration, and the dev
  // overlays that install global listeners on the user's own app.
  //
  // The second went at the paths a WRONG-SHAPED list or a STALE server page
  // reaches — a list that loses a key, repeats one, or renders a null row; a
  // server whose text disagrees with the client's; a component that rejects
  // after its tree was disposed. Five shipped defects came out of it, every
  // one of them rendering something visibly wrong with nothing in the console.
  //
  // The residual (~190 arms) is dominated by production-only NODE_ENV gates
  // (46, which vitest structurally cannot reach) and TypeScript-forced
  // defensive narrowings the public API cannot produce.
  coverageThresholds: { statements: 97, lines: 98, branches: 92 },
  // --expose-gc makes `globalThis.gc` available in the fork workers so the
  // GC-observable retention regression (for-lis-scratch-release.test.tsx)
  // RUNS in CI instead of skipping. One flag, no behavioral change for the
  // rest of the suite.
  overrides: {
    // `*.fixture.tsx` goes through the real compiler here too, so one set of cases runs in happy-dom and in Chromium.
    plugins: [compiledFixtures()],
    test: {
      // Vitest 4: pool options are top-level (`poolOptions` was removed).
      execArgv: ['--expose-gc'],
    },
  },
})
