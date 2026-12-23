const BUILD_OUTPUT_DIRS = new Set(['lib', 'dist', 'build'])

/**
 * Is the folder `name` build output? `lib`, `dist` and `build` are beside a
 * `package.json` or a `src` folder. Anywhere else, like `src/lib/`, they hold
 * the project's own code.
 *
 * `siblings` are the names in the folder that contains it.
 *
 * @example
 * isBuildOutput('lib', ['lib', 'package.json', 'src']) // true
 * isBuildOutput('lib', ['app.tsx', 'lib', 'routes']) // false: this is src/lib
 */
export function isBuildOutput(name: string, siblings: readonly string[]): boolean {
  return BUILD_OUTPUT_DIRS.has(name) && (siblings.includes('package.json') || siblings.includes('src'))
}
