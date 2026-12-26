// @vitest-environment node
import { join } from 'node:path'
import { appCode } from '@pyreon/test-utils/app-code'
import { hasBuiltLib } from '@pyreon/test-utils/built-lib'
import { describe, expect, it } from 'vitest'

const lib = (file: string) => join(import.meta.dirname, '../../lib', file)

// The built library: `scripts/default-export-build.mjs` keeps the default export
// apart from the code, so a bundler follows `X.name` to that one export.
describe.skipIf(!hasBuiltLib(lib('index.js'), 'the size of a default import'))('an app with a default import', () => {
  it.each([
    ['react', 'index.js', 'useState'],
    ['react-dom', 'dom.js', 'createRoot'],
  ])('%s: is the app with the named import', async (_name, file, name) => {
    const from = JSON.stringify(lib(file))
    const byName = await appCode(`import { ${name} } from ${from}; console.log(${name})`)

    expect(await appCode(`import X from ${from}; console.log(X.${name})`)).toBe(byName)
    expect(await appCode(`import * as X from ${from}; console.log(X.${name})`)).toBe(byName)
    // An app that hands the whole module on gets all of it.
    expect((await appCode(`import X from ${from}; console.log(X)`)).length).toBeGreaterThan(2 * byName.length)
  })
})
