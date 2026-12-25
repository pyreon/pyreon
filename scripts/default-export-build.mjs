import { existsSync, readFileSync } from 'node:fs'

/**
 * A step of the library build (`vl-tools.config.mjs`), for an entry whose
 * default export is the entry itself (`export * as default from './index'`,
 * as a CommonJS package like React has it). It becomes two files:
 * `index.named.js` with the code, and an `index.js` with two lines:
 *
 *   export * from './index.named.js'
 *   export * as default from './index.named.js'
 *
 * An app bundler follows `React.useState` through the second line to that one
 * function. In one file the default export is an object that holds every
 * export, and an app that uses it gets them all.
 */
const ITSELF = /^export \* as default from '\.\/[\w-]+'$/m

export function defaultExportBuild() {
  const entries = []

  return {
    name: 'pyreon:default-export-build',
    options(options) {
      const input = {}
      for (const [name, file] of Object.entries(options.input)) {
        const path = [file, `${file}.ts`, `${file}.tsx`].find((f) => existsSync(f))
        const splits = path !== undefined && ITSELF.test(readFileSync(path, 'utf8'))
        if (splits) entries.push(name)
        input[splits ? `${name}.named` : name] = file
      }

      return { ...options, input }
    },
    transform(code) {
      return ITSELF.test(code) ? { code: code.replace(ITSELF, ''), map: null } : null
    },
    generateBundle() {
      for (const name of entries) {
        const named = `./${name}.named.js`
        this.emitFile({
          type: 'asset',
          fileName: `${name}.js`,
          source: `export * from '${named}'\nexport * as default from '${named}'\n`,
        })
      }
    },
  }
}
