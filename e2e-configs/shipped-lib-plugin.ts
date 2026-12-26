import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { Plugin } from 'vite'

const PACKAGES = join(import.meta.dirname, '../packages')

interface Exports {
  bun?: string
  browser?: string
  import?: string
}

function exportsOf(dir: string): Record<string, Exports | string> {
  const { exports = {} } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    exports?: Record<string, Exports | string>
  }

  return exports
}

/** The built file that a package (`tools/react-compat`) exports as `entry` (`./jsx-runtime`). */
export function builtFile(name: string, entry: string): string {
  const dir = join(PACKAGES, name)
  const found = exportsOf(dir)[entry]
  if (typeof found !== 'object' || !found.import) {
    throw new Error(`[Pyreon] shipped-lib: packages/${name}/package.json names no built file for "${entry}".`)
  }

  return join(dir, found.import)
}

/** Each source file that a `@pyreon/*` package of this repository exports, with the built files next to it. */
function exportedFiles(): Map<string, Exports> {
  const files = new Map<string, Exports>()
  for (const category of readdirSync(PACKAGES, { withFileTypes: true })) {
    if (!category.isDirectory()) continue
    for (const name of readdirSync(join(PACKAGES, category.name))) {
      const dir = join(PACKAGES, category.name, name)
      if (!existsSync(join(dir, 'package.json'))) continue
      for (const entry of Object.values(exportsOf(dir))) {
        if (typeof entry === 'string' || !entry.bun || !entry.import) continue
        files.set(join(dir, entry.bun), {
          import: join(dir, entry.import),
          ...(entry.browser ? { browser: join(dir, entry.browser) } : {}),
        })
      }
    }
  }

  return files
}

/**
 * Reads the `@pyreon/*` packages of this repository from their built `lib/`, as an app does that installs them. A linked
 * package gives its source otherwise (`linked-source.ts` in `@pyreon/vite-plugin`). Put it before `pyreon()`.
 *
 * It exchanges the answer of that plugin, not the name in the import. In a compat app the plugin sends a name to another
 * package (`@pyreon/core/jsx-runtime` to the one of the layer), and an alias for the name would come before it.
 */
export function shippedLib(): Plugin {
  const files = exportedFiles()

  return {
    name: 'pyreon-e2e:shipped-lib',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      const skipSelf = { ...options, skipSelf: true }
      const found = await this.resolve(id, importer, skipSelf)
      const file = found?.id.split('?')[0] ?? ''
      const built = files.get(file)
      if (built) return this.resolve((this.environment.config.consumer === 'client' && built.browser) || built.import!, importer, skipSelf)
      if (file.startsWith(PACKAGES + sep) && file.split(sep)[PACKAGES.split(sep).length + 2] === 'src') {
        throw new Error(`[Pyreon] shipped-lib: "${id}" leads to ${file}, and its package.json names no built file for it.`)
      }

      return found
    },
  }
}
