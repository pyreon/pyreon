import { jsxSourceOf, projectLayers } from './compat-layer'

const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:\/__tests__\/)/

/**
 * Whether the Pyreon JSX compiler lowers this file, as far as a linter can
 * tell. It does not for test files (vitest's own JSX transform), for a project
 * that runs on a compat layer, or under a foreign `@jsxImportSource`.
 *
 * The answer decides what a signal read in JSX means. Compiled, `{count}` and
 * `<Comp x={count()} />` are both reactive (auto-call; `_rpd`). Not compiled, a
 * bare `{count}` child is a live accessor while `{count()}` and `x={count()}`
 * are read once.
 */
export function isCompiledByPyreon(filePath: string, source: string): boolean {
  const file = filePath.replace(/\\/g, '/')
  const jsxSource = jsxSourceOf(source) ?? '@pyreon/core'

  return !TEST_FILE.test(file) && jsxSource === '@pyreon/core' && projectLayers(file).length === 0
}

/** Whether `<Comp x={count()} />` stays live. In a Solid project the build step of the layer makes it so. */
export function keepsPropsLive(filePath: string, source: string): boolean {
  const file = filePath.replace(/\\/g, '/')

  return isCompiledByPyreon(file, source) || (!TEST_FILE.test(file) && isProjectDependency(file, '@pyreon/solid-compat'))
}
