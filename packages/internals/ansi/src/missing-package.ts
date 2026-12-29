/** How Node, Bun, Vite (the dev server, a bundle, `ssrLoadModule`) and a browser say that an import has no target. */
const NO_TARGET = '(?:Cannot find (?:module|package)|Could not resolve|Failed to (?:load url|resolve (?:import|module specifier)))'

/** Causes followed: a loader may wrap the error of another one. Limited, because a chain can be a circle. */
const DEPTH = 5

/**
 * Whether an `import()` failed because one of the packages `names` is not
 * installed. A path in a package (`vite-plugin/server`) counts as the package.
 *
 * Only then may a message say "not installed" and name an install command. The
 * same `catch` also gets a package that this one needs, a build of it for
 * another platform, and an error in its code. Those errors name something else, and the
 * reader needs them as they are.
 *
 * @example
 * try {
 *   sharp = await import('sharp')
 * } catch (error) {
 *   throw isPackageMissing(error, 'sharp') ? new Error('… bun add sharp (or npm/pnpm/yarn)', { cause: error }) : error
 * }
 */
export function isPackageMissing(error: unknown, ...names: string[]): boolean {
  const packages = names.join('|').replaceAll('.', '\\.')
  const says = new RegExp(`${NO_TARGET} ["']?(?:${packages})(?:/[^\\s"']*)?(?:["'\\s]|$)`)
  let at = error as { message?: unknown; cause?: unknown } | null | undefined
  for (let depth = 0; at && depth < DEPTH; depth++) {
    if (says.test(String(at.message))) return true
    at = at.cause as typeof at
  }

  return false
}
