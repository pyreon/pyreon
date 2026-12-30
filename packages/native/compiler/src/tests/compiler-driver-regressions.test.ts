import { type CompilerPlugin, createCompiler } from '../index'
import { transform } from './charts-plugin'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'

const APP = 'export function Example() { return <Text>hello</Text> }'

/** Whether the chart plugin gives `source` the types of its engine, which it does for a file that imports the package. */
function hasEngineTypes(source: string): boolean {
  let found = false
  const probe: CompilerPlugin = {
    name: 'probe',
    apiVersion: 2,
    prepareIR(module) {
      found = module.structs.some(({ name }) => name === 'PyreonChartPt')
    },
  }
  createCompiler({ plugins: [...FIRST_PARTY_PLUGINS, probe] }).transform(source, { target: 'kotlin' })

  return found
}

describe('compiler driver input contracts', () => {
  it('rejects an unknown target before emitting another language', () => {
    expect(() => transform(APP, { target: 'rust' as never })).toThrow(
      /Unknown native compiler target "rust".*swift, kotlin/,
    )
  })
  it.each([
    "// import { Chart } from '@pyreon/charts'\n",
    "/* import { Chart } from '@pyreon/charts' */\n",
    'const example = "import { Chart } from \'@pyreon/charts\'";\n',
  ])('ignores import text outside the AST: %s', (prefix) => {
    expect(hasEngineTypes(prefix + APP)).toBe(false)
  })
  it.each([
    "import '@pyreon/charts';",
    "import { Chart } from /* package */ '@pyreon/charts';",
    "import { Chart } from '@pyreon/\\u0063harts';",
    "import type { Slice } from '@pyreon/charts/engine';",
  ])('detects real chart imports: %s', (prefix) => {
    expect(hasEngineTypes(prefix + APP)).toBe(true)
  })
  it('ignores non-engine subpaths', () => {
    expect(hasEngineTypes("import '@pyreon/charts/examples';" + APP)).toBe(false)
  })
})
