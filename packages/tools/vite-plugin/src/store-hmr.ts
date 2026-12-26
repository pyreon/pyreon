/**
 * Which modules get the hot reload of top-level signals that stores have
 * (#5097): the `.ts` / `.mts` / `.js` / `.mjs` files of the app itself, which
 * the JSX compile never sees. What is rewritten in them is `storeSignals` in
 * `reactive-calls.ts`.
 */
import { realpathSync } from 'node:fs'
import { resolve as pathResolve } from 'node:path'
import { normalizePath } from 'vite'

/**
 * Whether `id` is a script module of the app itself: inside the Vite root
 * (its spelling or its real path, since Vite ids are real paths), and, on the
 * path below the root, not in `node_modules`, `tests/` or `__tests__/`, and
 * not a test, config or declaration file (those run in Node or the test
 * runner, not in the module graph hot reload updates).
 */
export function createAppScriptFilter(root: () => string): (id: string) => boolean {
  let roots: string[] | undefined

  return (id) => {
    roots ??= rootSpellings(root())
    const file = id.split('?')[0]!
    const base = roots.find((r) => file.startsWith(r))
    if (base === undefined) return false
    const rel = file.slice(base.length)

    return (
      !/(?:^|\/)(?:node_modules|tests|__tests__)\//.test(rel) &&
      !/\.(?:test|spec|config|d)\.[cm]?[jt]s$/.test(rel)
    )
  }
}

function rootSpellings(root: string): string[] {
  const given = normalizePath(pathResolve(root))
  let real = given
  try {
    real = normalizePath(realpathSync(given))
  } catch {
    // A root that does not exist yet: its spelling is all there is.
  }

  return [...new Set([given, real])].map((r) => `${r}/`)
}
