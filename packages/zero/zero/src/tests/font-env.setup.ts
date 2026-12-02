/**
 * Vitest `setupFiles` for zero: every test file starts without the font
 * environment overrides of the shell or CI job that runs it.
 *
 * `PYREON_FONT_CACHE_DIR` moves `fontPlugin`'s download cache, which is keyed
 * by the stylesheet URL. CI's Build job exports it (so example builds share one
 * cached copy of the real Google Fonts download) before it runs the coverage
 * step; inherited by the tests, it made every file share that one directory, so
 * a test that mocks `fetch` for `family=Inter` read the real cached stylesheet
 * (or another test file's mock) instead of its own response (#4996).
 * `PYREON_FONT_FETCH_ERROR` likewise changes the default `onFetchError`.
 *
 * Tests that exercise these variables set and restore them themselves
 * (`font-fetch-retry.test.ts`).
 */
for (const key of ['PYREON_FONT_CACHE_DIR', 'PYREON_FONT_FETCH_ERROR']) {
  delete process.env[key]
}
