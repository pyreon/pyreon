/**
 * What the prerender pass ACTUALLY produced — recorded by the SSG plugin,
 * read by the build summary.
 *
 * The summary used to derive its page count by walking `dist` for `.html`
 * files. That is wrong in exactly the case that matters: when a route fails to
 * prerender, the untouched client shell is still sitting on disk, so it counts
 * as a rendered page. A build that rendered four of five pages reported
 *
 *     ○ 5 prerendered pages (2.20 MB html)
 *
 * while one of those "pages" was a 356-byte empty shell.
 *
 * Continuing past a failed path is deliberate: every page is tried and every
 * error is printed before a build without a server ends with an error, and a
 * build with one goes on because its server renders the page. This module carries the real
 * numbers the short distance between the two plugins so the summary can say
 * what happened.
 *
 * Module state rather than a `globalThis` seam: both plugins live in THIS
 * package and run in the same process within one build, so there is no
 * instance boundary to cross. `resetSsgOutcome` exists because a single
 * process can run more than one build (tests, a watcher, the nested SSR
 * sub-build) and a stale outcome would be worse than none.
 */

export interface SsgOutcome {
  /** Paths that produced real HTML. */
  rendered: number
  /** Size of that HTML. */
  bytes: number
  /** Paths without a page because their render threw. */
  failed: number
  /** Patterns of the routes without any page, because their `getStaticPaths` failed. */
  failedRoutes: string[]
  /** Where the failures are recorded, when the artifact was written. */
  errorArtifact?: string
}

let current: SsgOutcome | undefined

export function recordSsgOutcome(outcome: SsgOutcome): void {
  current = outcome
}

export function readSsgOutcome(): SsgOutcome | undefined {
  return current
}

export function resetSsgOutcome(): void {
  current = undefined
}
