/**
 * `styled('select')` in a `.ts` file: the JSX compile, which turns on the handling
 * of late options and limits, never sees the file, so the plugin does it.
 */
import { describe, expect, it } from 'vitest'
import pyreonPlugin, { type PyreonPluginOptions } from '../index'

type Transform = (
  this: { warn: () => void; resolve: () => Promise<null> },
  code: string,
  id: string,
  options?: { ssr: boolean },
) => Promise<{ code: string } | undefined>

interface Setting {
  id?: string
  ssr?: boolean
  options?: PyreonPluginOptions
}

/** What the plugin adds at the end of the script `code`. */
async function added(code: string, { id = '/app/src/styles.ts', ssr = false, options }: Setting = {}): Promise<string> {
  const plugin = pyreonPlugin(options)
  const config = plugin.config as (user: object, env: object) => unknown
  config({ root: '/app' }, { command: 'build' })
  const out = await (plugin.transform as unknown as Transform).call({ warn() {}, resolve: async () => null }, code, id, { ssr })
  if (!out) return ''
  expect(out.code.startsWith(code)).toBe(true)

  return out.code.slice(code.length)
}

const OPTIONS = '\nimport { trackSelectOptions as _$trackSelectOptions } from "@pyreon/runtime-dom";\n_$trackSelectOptions();\n'
const LIMITS = '\nimport { trackInputLimits as _$trackInputLimits } from "@pyreon/runtime-dom";\n_$trackInputLimits();\n'
const FIELD = 'import { trackVisitorChanges as _$trackVisitorChanges } from "@pyreon/runtime-dom";\n_$trackVisitorChanges();\n'
const SELECT = "import { styled } from '@pyreon/styler'\nexport const Select = styled('select')`color: red;`\n"

describe('a script that makes a control', () => {
  it.each([
    ["styled('select')", SELECT, OPTIONS],
    ['styled.select', 'export const Select = styled.select`color: red;`', OPTIONS],
    ["h('select')", "export const pick = (props) => h('select', props)", OPTIONS],
    ['rocketstyle', "export const Select = rocketstyle()({ name: 'Select', component: 'select' })", OPTIONS],
    ['a range', "export const Volume = Base.attrs({ tag: 'input', type: 'range' })", LIMITS],
    ["styled('input')", "export const Input = styled('input')`color: red;`", '\n'],
    ['styled.textarea', 'export const Area = styled.textarea`color: red;`', '\n'],
    ['a field of @pyreon/primitives that is passed on', "export { Field } from '@pyreon/primitives'", '\n'],
  ])('%s', async (_name, code, lines) => {
    expect(await added(code)).toBe(lines + FIELD)
  })

  it.each(['/app/src/styles.js', '/app/src/styles.mjs', '/app/src/styles.mts', '/packages/ui/src/styles.ts'])('in %s', async (id) => {
    expect(await added(SELECT, { id })).toBe(OPTIONS + FIELD)
  })
})

describe('nothing is added', () => {
  it.each([
    ['for another word', "emit('select'); track({ kind: 'select' })"],
    ['for a comment', "// styled('select')"],
    ['for another tag', "export const Box = styled('div')`color: red;`"],
    ['to a script that does not parse', "const = styled('select')"],
  ])('%s', async (_name, code) => {
    expect(await added(code)).toBe('')
  })

  it('on the server', async () => {
    expect(await added(SELECT, { ssr: true })).toBe('')
  })

  it('for a compat app, whose modules the plugin does not compile either', async () => {
    expect(await added(SELECT, { options: { compat: 'react' } })).toBe('')
  })

  it('to a package of the framework, which is one module', async () => {
    expect(await added(SELECT, { id: '/app/node_modules/@pyreon/elements/lib/index.js' })).toBe('')
  })
})
