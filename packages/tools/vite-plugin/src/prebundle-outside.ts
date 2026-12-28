import type { Rollup } from 'vite'

type Awaitable<T> = T | Promise<T>

/** A plugin for `optimizeDeps.rolldownOptions`, where a hook gets less than in the app's own bundle. */
export interface PrebundlePlugin {
  name: string
  resolveId(
    id: string,
    importer: string | undefined,
    options: { kind?: string },
  ): Promise<{ id: string; external?: 'absolute' } | undefined>
  load(id: string): string | undefined
  generateBundle?(this: Pick<Rollup.PluginContext, 'emitFile'>): void
}

/**
 * Leaves an import out of what the dev server bundles ahead, so that the app's plugins see it. `outside` says under which
 * name, if at all.
 *
 * A `require()` has no such way out, as neither the browser nor Vite's module runner has one: it reads a small module that
 * imports the same thing. `exported` is what this module gives, with the namespace of the import as `all`.
 */
export function keepOutside(
  name: string,
  exported: string,
  outside: (id: string, importer: string | undefined, kind: string | undefined) => Awaitable<string | undefined>,
): PrebundlePlugin {
  const required = `\0${name}:`

  return {
    name,
    async resolveId(id, importer, { kind }) {
      if (importer?.startsWith(required)) return { id, external: 'absolute' }
      const file = await outside(id, importer, kind)
      if (!file) return undefined

      return kind === 'require-call' ? { id: required + file } : { id: file, external: 'absolute' }
    },
    load(id) {
      if (!id.startsWith(required)) return undefined

      return `import * as all from ${JSON.stringify(id.slice(required.length))}\nmodule.exports = ${exported}\n`
    },
  }
}
