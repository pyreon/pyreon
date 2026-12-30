/** How the tests of this package compile JSX, in Node and in Chromium. */
import { transformAsync } from '@babel/core'
import { compileSolid } from '@pyreon/vite-plugin/internal'
import solidPreset from 'babel-preset-solid'

/**
 * The step that `pyreon({ compat: 'solid' })` runs for the files of an app. The plugin itself leaves those of Pyreon alone.
 * A page of `src/tests/pages` is asked for twice: `?layer` is compiled in this way, and `?solid` for `solid-js`, by its compiler.
 */
export const solidReads = {
  name: 'solid-reads',
  enforce: 'pre' as const,
  async transform(code: string, id: string) {
    const [file = '', query = ''] = id.split('?')
    if (!/\/solid-compat\/src\/.*\.[jt]sx$/.test(file)) return null
    const layer = `${import.meta.dirname}/src/index.ts`
    if (!query.startsWith('solid')) {
      return compileSolid(code.replaceAll(/'solid-js(\/web|\/store)?'/g, (name) => (query.startsWith('layer') ? `'${layer}'` : name)), file, true)
    }
    const made = await transformAsync(code, { filename: file, babelrc: false, configFile: false, presets: [[solidPreset, { generate: 'dom' }]] })

    return { code: String(made?.code).replaceAll(/(['"])solid-js(?:\/(web|store))?\1/g, (_, _quote, part?: string) => (part ? `'solid-js/${part}/dist/${part}.js'` : `'solid-js/dist/solid.js'`)) }
  },
}

export const jsx = { oxc: { jsx: { runtime: 'automatic', importSource: '@pyreon/solid-compat' } } } as object
