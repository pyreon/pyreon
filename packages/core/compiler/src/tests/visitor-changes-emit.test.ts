/**
 * Which modules ask the runtime to keep what a visitor did before the page was
 * hydrated (`trackVisitorChanges()`): those with a form field, whatever its props
 * are and however it is made, so that an app without one does not carry the code.
 * Both backends, byte for byte.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { FIELD_COMPONENTS } from '../controls'
import { transformJSX_JS } from '../jsx'

type Native = (code: string, file: string, ssr: boolean, known: null) => { code: string }

let native: Native | null = null

try {
  const requireAddon = createRequire(import.meta.url)
  const here = dirname(fileURLToPath(import.meta.url))
  native = (requireAddon(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformJsx: Native }).transformJsx
} catch {
  // The JS contract still runs; native parity runs when the addon is built.
}

const CALL = 'import { trackVisitorChanges as _$trackVisitorChanges } from "@pyreon/runtime-dom";\n_$trackVisitorChanges();\n'

/** How often the module `source` asks for it, after both backends agreed on its code. */
function asks(source: string, ssr = false): number {
  const { code } = transformJSX_JS(source, 'a.tsx', { ssr })
  if (native) expect(native(source, 'a.tsx', ssr, null).code).toBe(code)

  return code.split(CALL).length - 1
}

describe('a module with a form field asks for it once', () => {
  it.each([
    ['an <input> without a value', 'const A = () => <input onInput={f} />'],
    ['a <textarea>', 'const A = () => <textarea />'],
    ['a <select>', 'const A = () => <select><option>a</option></select>'],
    ['a field deep in a template', 'const A = () => <form><p><label>a<input value={v()} /></label></p></form>'],
    ['a field in a condition', 'const A = () => <p>{on() ? <textarea value={v()} /> : null}</p>'],
    ['a field with a spread', "const A = () => <input {...form.register('email')} />"],
    ['all of them', 'const A = () => <form><input /><input /><textarea /><select /></form>'],
    ['h()', "const A = () => h('input', null)"],
    ['h() with a name that is one of two', "const A = (p) => h(p.many ? 'textarea' : 'input', p)"],
    ['a tag prop', '<Element tag="textarea" />'],
    ["styled('input')", "const Input = styled('input')``"],
    ['styled.textarea', 'const Area = styled.textarea``'],
    ["kinetic('select')", "const Box = kinetic('select')"],
    ['rocketstyle on a tag', "const Input = rocketstyle()({ name: 'Input', component: 'input' })"],
    ['attrs', "const Input = Base.attrs({ tag: 'input' })"],
    ['Dynamic', '<Dynamic component="input" />'],
    ['Dynamic with a name that is one of two', "<Dynamic component={long() ? 'textarea' : 'input'} />"],
    ['a field of @pyreon/primitives', "import { Field, Stack } from '@pyreon/primitives'\nconst A = () => <Stack><Field value={v} /></Stack>"],
    ['one with another name', "import { Toggle as Switch } from '@pyreon/primitives'\nconst A = () => <Switch value={v} />"],
    ['one that is passed on', "export { Select } from '@pyreon/primitives'"],
    ['all of @pyreon/primitives', "import * as P from '@pyreon/primitives'\nconst A = () => <P.Toggle value={v} />"],
    ['the field of a feature', 'const A = () => <tasks.Field form={form} name="title" />'],
  ])('%s', (_name, source) => {
    expect(asks(source)).toBe(1)
    expect(asks(source, true)).toBe(0)
  })
})

// Both backends have the list: a name that one of them misses gives other code.
describe.each([...FIELD_COMPONENTS])('%s of one of our packages', (name) => {
  it.each([
    ['imported', `import { ${name} } from '@pyreon/new'\nconst A = () => <${name} />`],
    ['a member', `const A = () => <tasks.${name} />`],
    ['passed on', `export { ${name} } from '@pyreon/new'`],
  ])('%s', (_name, source) => {
    expect(asks(source)).toBe(1)
  })
})

describe('any other module does not', () => {
  it.each([
    ['a button', 'const A = () => <button onClick={f}>a</button>'],
    ['a component with the name of a field', 'const A = () => <Input value={v()} />'],
    ['a word in a call', "emit('input'); el.addEventListener('select', f)"],
    ['a word in an object', "const A = () => <p>{t({ kind: 'textarea' })}</p>"],
    ['a word in a text', 'const A = () => <p>input</p>'],
    ['another tag', "const Box = styled('div')``"],
    ['another component of @pyreon/primitives', "import { Stack } from '@pyreon/primitives'\nconst A = () => <Stack />"],
    ['a component of another package', "import { Field } from './ui'\nconst A = () => <Field />"],
    ['another member', 'const A = () => <Tabs.Panel />'],
    ['a tag that is only known when the app runs', 'const A = (p) => <Dynamic component={p.kind} />'],
  ])('%s', (_name, source) => {
    expect(asks(source)).toBe(0)
  })
})

it('an app may import trackVisitorChanges itself in the same module', () => {
  const source = "import { trackVisitorChanges } from '@pyreon/runtime-dom'\ntrackVisitorChanges()\nconst A = () => <input />"
  const { code } = transformJSX_JS(source, 'a.tsx')
  expect(asks(source)).toBe(1)
  expect(parseSync('a.tsx', code, { showSemanticErrors: true }).errors, code).toEqual([])
})
