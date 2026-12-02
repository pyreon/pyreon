import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'zero',
  excludeBrowserTests: true,
  // Logic in src/index.ts (zero's main re-export + setup). Keep measured.
  includeIndexInCoverage: true,
  // Font tests must not inherit PYREON_FONT_CACHE_DIR / PYREON_FONT_FETCH_ERROR
  // from the shell or CI job (src/tests/font-env.setup.ts).
  setupFiles: ['./src/tests/font-env.setup.ts'],
  // Integration-tier: Vite build-time plugins, server-runtime
  // infrastructure, and JSX-component browser surfaces. These
  // run in real Vite builds / real Node servers / real browser
  // sessions and are exercised by example apps and end-to-end
  // tests, not by Node-side vitest. PR #323 finding.
  coverageExclude: [
    // Build-time / Vite plugins:
    'src/vite-plugin.ts',
    'src/ssg-plugin.ts',
    'src/ssr-plugin.ts',
    'src/ssr-build-shared.ts',
    'src/app.ts',
    'src/favicon.ts',
    'src/favicon-ico.ts', // split out of favicon.ts
    'src/font.ts',
    'src/icons-plugin.ts',
    'src/image-plugin.ts',
    'src/image-processing.ts', // split out of image-plugin.ts
    'src/og-image.ts',
    'src/og-image-render.ts', // split out of og-image.ts
    // Server-runtime middleware / SSR entry:
    'src/entry-server.ts',
    'src/cache.ts',
    'src/cache-glob.ts', // split out of cache.ts
    'src/compression.ts',
    'src/compression-filter.ts', // split out of compression.ts
    'src/isr.ts',
    'src/i18n-routing.ts',
    'src/i18n-locale-guards.ts', // split out of i18n-routing.ts
    'src/ai.ts',
    'src/ai-manifests.ts', // split out of ai.ts
    'src/actions.ts',
    'src/actions-core.ts', // the implementation behind the actions.ts barrel
    'src/logger.ts',
    'src/seo.ts',
    'src/seo-internals.ts', // split out of seo.ts
    // JSX components (browser-tested):
    'src/link.tsx',
    'src/image.tsx',
    'src/script.tsx',
    // Browser-only utility:
    'src/utils/intersection-observer.ts',
    'src/utils/use-intersection-observer.ts',
    // PerformanceObserver-driven; covered by web-vitals.browser.test.ts in real Chromium.
    'src/web-vitals.ts',
    'src/theme.tsx', // JSX components — browser-tested integration tier
    'src/client.ts', // browser-runtime entry; tested via real-Chromium e2e
    'src/islands-navigation.ts', // split out of client.ts
    'src/fs-router.ts', // file-system router — exercised by integration fixtures
    // Integration-test fixtures — these are sample apps the integration
    // tests boot, not production source. They count as 0% in coverage
    // because the tests don't import them directly; vite picks them up
    // at run time.
    'src/tests/**',
    'src/index.ts', // zero's main re-export; covered by transitive use, not direct import
    'src/_404.ts',
    'src/_layout.tsx',
    'src/routes/**',
  ],
  // Ratcheted 94/85 → 96/92 (2026-09 coverage campaign). Measured 96.78
  // statements / 92.23 branches after suites covering hreflang generation,
  // the dev-server locale redirect, adapter `_routes.json` + `revalidate`,
  // certificate-cache renewal, the perf-advisor manifest walk, CORS origin
  // resolution and RSS output. Statements now clear the 95 floor outright;
  // branches keep an exemption. Raise as tests land, never lower to absorb
  // a regression (BELOW_FLOOR_EXEMPTIONS in scripts/check-coverage.ts
  // mirrors these and the drift check requires they match exactly).
  // One Vite cache dir per dev server / build in the tests, all under a
  // per-run directory this removes at the end (src/tests/vite-test-cache.ts).
  overrides: { test: { globalSetup: ['./src/tests/vite-test-cache.setup.ts'] } },
  coverageThresholds: {
    statements: 96,
    branches: 92,
    functions: 95,
    lines: 95,
  },
})
