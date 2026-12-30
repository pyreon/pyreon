import { mergeConfig } from 'vite'
import type { ViteUserConfig as VitestUserConfig } from 'vitest/config'
import { createBaseConfig } from './base.ts'
import { nodeExcludeBrowserTests, sharedConfig } from './internals.ts'
import {
  type CoverageThresholds,
  type PackageCategory,
  resolveThresholds,
} from './thresholds.ts'

export interface DefineNodeConfigOptions {
  /**
   * Package category. Drives the coverage-threshold default
   * (see `CATEGORY_DEFAULTS` in `./thresholds`). Omit for a
   * package that doesn't fit any category — the legacy 90/90/90/90
   * default applies.
   */
  category?: PackageCategory
  /**
   * Test runtime environment. Default `'node'` (matches
   * `createBaseConfig`'s default). Set to `'happy-dom'` for any
   * package that touches the DOM (runtime-dom, router, ui-system,
   * compat layers, hooks, ...).
   */
  environment?: 'node' | 'happy-dom' | 'jsdom'
  /**
   * Append `**\/*.browser.test.{ts,tsx}` to the Node runner's exclude
   * list. Required when the package ALSO ships a sibling
   * `vitest.browser.config.ts` — otherwise the Node runner would try
   * to execute browser-only tests under happy-dom and fail in confusing
   * ways. Default `false`.
   */
  excludeBrowserTests?: boolean
  /**
   * Per-package coverage-threshold overrides. Merges OVER the category
   * default — partial overrides (`{ branches: 70 }`) keep the other 3
   * metrics at the category default.
   */
  coverageThresholds?: Partial<CoverageThresholds>
  /**
   * Extra files to exclude from coverage measurement. Appended to
   * the base config's defaults
   * (`src/**\/*.test.{ts,tsx}`, `src/**\/index.ts`, `src/bin/**`).
   */
  coverageExclude?: string[]
  /**
   * Set to `true` for packages whose logic lives in `src/index.ts`
   * (not just re-exports). The default coverage-exclude list always
   * contains `src/**\/index.ts` and `mergeConfig` arrays append-only,
   * so this option post-filters the exclude list to drop that pattern.
   *
   * Known consumer: `@pyreon/runtime-server` — `renderToString` and
   * the full SSR pipeline live in `src/index.ts`.
   */
  includeIndexInCoverage?: boolean
  /**
   * Vitest `setupFiles` — forwarded verbatim to the base config.
   */
  setupFiles?: string[]
  /**
   * Escape hatch for per-package quirks (extra plugins, custom
   * resolver options, alias overrides, etc.). Applied LAST via
   * `mergeConfig`, so this wins last on scalar fields and appends on
   * array fields (vitest's standard merge semantics).
   */
  overrides?: VitestUserConfig
}

/**
 * Define a vitest config for a Pyreon package — single canonical shape
 * that absorbs the chaotic merge-order patterns the 62 per-package
 * configs grew organically.
 *
 * Internally executes the merge in ONE canonical order:
 *
 *   mergeConfig(sharedConfig, createBaseConfig(...))     then
 *   mergeConfig(...above, nodeExcludeBrowserTests if requested)   then
 *   mergeConfig(...above, overrides)
 *
 * `sharedConfig` first means its aliases + bun condition + retry +
 * timeout form the BASE; the category defaults from
 * `createBaseConfig` come next (so they can extend sharedConfig's
 * `test` block without overwriting its scalar fields); browser-test
 * exclusion is appended after; per-package overrides are last.
 *
 * The merge order is documented + locked by
 * `src/tests/byte-identical.test.ts` — a regression test that snapshots
 * the resolved config for a reference package per category and asserts
 * it byte-matches the pre-migration manual merge.
 */
export function defineNodeConfig(
  opts: DefineNodeConfigOptions = {},
): VitestUserConfig {
  const thresholds = resolveThresholds(opts.category, opts.coverageThresholds)
  // Options built conditionally — root tsconfig's
  // `exactOptionalPropertyTypes: true` means we can't pass `undefined`
  // to an optional field that doesn't list `undefined` in its type.
  // Spreading conditionally omits the keys entirely when undefined.
  const base = createBaseConfig({
    environment: opts.environment ?? 'node',
    coverageThresholds: thresholds,
    /* v8 ignore start — optional defensive conditionals; both branches structurally exercised across the test corpus */
    ...(opts.setupFiles && { setupFiles: opts.setupFiles }),
    ...(opts.coverageExclude && { coverageExclude: opts.coverageExclude }),
    /* v8 ignore stop */
  })

  // Test-directory files (setup.ts, fixtures, helpers under `src/**/tests/` or
  // `src/**/__tests__/`) are test INFRASTRUCTURE, not the system under test. The base config's
  // default excludes `*.test.{ts,tsx}` but a non-`.test` file like
  // `src/tests/setup.ts` slips through and is measured at 0% — silently
  // dragging the package's statement/line coverage. Exclude the whole test
  // dir from coverage measurement (this does NOT affect which tests RUN —
  // coverage.exclude is independent of the test include/exclude globs).
  {
    const coverage = base.test?.coverage as { exclude?: string[] } | undefined
    if (coverage) {
      coverage.exclude = [...(coverage.exclude ?? []), 'src/**/tests/**', 'src/**/__tests__/**']
    }
  }

  // Post-filter: drop `src/**/index.ts` from coverage.exclude when the
  // user has logic in their index file. mergeConfig is append-only on
  // arrays, so this is the only way to REMOVE a default exclude.
  /* v8 ignore next 8 — opt-in `includeIndexInCoverage` defensive guards; tests cover the truthy path */
  if (opts.includeIndexInCoverage) {
    const coverage = base.test?.coverage as { exclude?: string[] } | undefined
    if (coverage?.exclude) {
      coverage.exclude = coverage.exclude.filter(
        (p) => p !== 'src/**/index.ts',
      )
    }
  }

  let merged = mergeConfig(sharedConfig, base)
  if (opts.excludeBrowserTests) {
    merged = mergeConfig(merged, nodeExcludeBrowserTests)
  }
  if (opts.overrides) {
    // Vitest keeps compiled files on disk, under a key that holds the NAME of
    // each plugin and not its code. After an edit in the compiler, a test
    // compiled by `pyreon()` would run the output of the old one.
    if (opts.overrides.plugins?.length) {
      merged = mergeConfig(merged, { test: { fsModuleCache: false } })
    }
    merged = mergeConfig(merged, opts.overrides)
  }
  return merged
}
