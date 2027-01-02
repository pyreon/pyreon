import { basename } from 'node:path'
import { transformWithOxc, type Plugin } from 'vite'
import { ownJsx, packagesWithOwnJsx } from '../../../../scripts/own-jsx.mjs'

const isTest = (id: string): boolean => /\/(?:tests|__tests__)\//.test(id) || id.endsWith('.test.tsx')

/**
 * The plugin of the package build, for tests: the source of each package that compiles its JSX with our own compiler
 * (`scripts/own-jsx.mjs`) is compiled the same way wherever a test reads it, so a test sees what ships.
 *
 * It writes the `jsx()` calls as well, as the build does. So `@pyreon/vite-plugin`, which some browser tests have for
 * their own JSX, finds none in these files and makes no templates that `lib/` does not have.
 */
export function ownJsxInTests(root: string): Plugin {
  const folders = packagesWithOwnJsx(root)
  const sources = folders.map((folder) => `${folder}/src/`)
  const { name, enforce, transform } = ownJsx()

  return {
    // The cache of Vitest knows a plugin by its name. A package that joins the list must not get its old file back.
    name: `${name}:${folders.map((folder) => basename(folder)).join()}`,
    enforce,
    transform: {
      filter: { id: /\/packages\/.+\.tsx$/ },
      async handler(code, id) {
        if (isTest(id) || !sources.some((source) => id.startsWith(source))) return null
        const { code: compiled, map } = await transform.handler(code, id)

        return transformWithOxc(compiled, id, { jsx: { runtime: 'automatic', importSource: '@pyreon/core' } }, map ?? undefined)
      },
    },
  }
}
