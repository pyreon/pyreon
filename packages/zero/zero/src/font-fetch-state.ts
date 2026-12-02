// ─── font-fetch-state.ts ────────────────────────────────────────────────────
//
// Internal: the retry schedule of `fontPlugin`'s Google Fonts download. Kept
// out of the public `font.ts` entry so its test seam is not public API; tests
// reach it through `@pyreon/zero/internal-server`.

/**
 * Wait before each retry, in ms (attempts 2, 3, 4): 13 s of waiting rides
 * out a short provider or network outage, inside the 60 s deadline.
 */
export const DEFAULT_FONT_FETCH_BACKOFF_MS: readonly number[] = [1000, 3000, 9000]

let backoff: readonly number[] = DEFAULT_FONT_FETCH_BACKOFF_MS

/** The current retry waits. */
export function fontFetchBackoffMs(): readonly number[] {
  return backoff
}

/**
 * Test seam: shorten the retry waits (no argument restores the default).
 * @internal
 */
export function _setFontFetchBackoffForTests(ms?: readonly number[]): void {
  backoff = ms ?? DEFAULT_FONT_FETCH_BACKOFF_MS
}
