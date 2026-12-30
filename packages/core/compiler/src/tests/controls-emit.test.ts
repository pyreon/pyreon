/**
 * A control that is made from the NAME of its tag (`styled('select')`,
 * `h('select', …)`, `tag="select"`) needs the same handling of the runtime as one
 * that stands in the JSX: `trackSelectOptions()` for options that come later,
 * `trackInputLimits()` for limits that come later. One module per case and never a
 * `<select value>` beside it: that turns the handling on for the whole app. Both
 * backends, byte for byte.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { controlSetup, FIELD_COMPONENTS, mayHaveControls } from '../controls'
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

const CALL = /^import \{ (\w+) as _\$\1 \} from "@pyreon\/runtime-dom";\n_\$\1\(\);\n/gm

/** Of any field; see `visitor-changes-emit.test.ts`. */
const FOR_ANY_FIELD = 'trackVisitorChanges'

/** The functions the module `source` calls, after both backends agreed on its code. */
function hooks(source: string): string[] {
  const { code } = transformJSX_JS(source, 'a.tsx')
  if (native) {
    expect(native(source, 'a.tsx', false, null).code).toBe(code)
    const server = transformJSX_JS(source, 'a.tsx', { ssr: true }).code
    expect(native(source, 'a.tsx', true, null).code).toBe(server)
    expect(server).not.toContain('_$track')
  }

  return [...code.matchAll(CALL)].map((m) => m[1]!).filter((name) => name !== FOR_ANY_FIELD)
}

const OPTIONS = ['trackSelectOptions']
const LIMITS = ['trackInputLimits']

describe('a select that is made from its name', () => {
  it.each([
    ["styled('select')", "const S = styled('select')`color: red;`"],
    ['styled("select", options)', 'const S = styled("select", { layer: "base" })`color: red;`'],
    ['styled.select', 'const S = styled.select`color: red;`'],
    ['an imported name of its own', "import { styled as s } from '@pyreon/styler'\nconst S = s('select')``"],
    ['a member of an imported name of its own', "const S = s.select``\nimport { styled as s } from '@pyreon/styler'"],
    ["kinetic('select')", "const S = kinetic('select').preset(fade)"],
    ['rocketstyle on a tag', "const S = rocketstyle()({ name: 'S', component: 'select' })"],
    ['rocketstyle on an element', "const S = rs({ name: 'S', component: Element }).attrs({ tag: 'select' }).theme({})"],
    ['attrs of a function', "const S = Base.attrs((props) => ({ tag: props.many ? 'div' : 'select' }))"],
    ['a config', "const S = Base.config({ component: 'select' })"],
    ['h() with a value', "const A = () => h('select', { value: 'b' })"],
    ['h() with a name in quotes', "const A = () => h('select', { 'value': v })"],
    ['h() with a short value', "const A = ({ value }) => h('select', { value })"],
    ['h() with a getter', "const A = () => h('select', { get value() { return v() } })"],
    ['h() with a spread', "const A = (p) => h('select', { class: 'x', ...p })"],
    ['h() with a computed name', "const A = (p) => h('select', { [k]: v })"],
    ['h() with props from elsewhere', "const A = (props) => h('select', props, kids)"],
    ['h() with arguments from elsewhere', "const A = (args) => h('select', ...args)"],
    ['h() in type layers', "const A = () => h(('select' as any), ({ value: 'b' } satisfies P))"],
    ['an imported h', "import { h as el } from '@pyreon/core'\nconst A = () => el('select', { value: 'b' })"],
    ['a tag in a prop', '<Element tag="select" value={v()} />'],
    ['a tag in a prop, with a spread', '<Element {...p} tag="select" />'],
    ['a tag that can be a select', "<Element tag={many() ? 'div' : 'select'} value={v()} />"],
    ['a default tag', "<Element tag={props.tag ?? `select`} value={v()} />"],
    ['as', '<Box as="select" value={v()} />'],
    ['<Dynamic>', '<Dynamic component="select" value={v()} />'],
    ['a member component', '<Ui.Element tag="select" value={v()} />'],
    ['a component in a prop of another one', '<Field control={<Element tag="select" value={v()} />} />'],
  ])('%s', (_name, source) => {
    expect(hooks(source)).toEqual(OPTIONS)
  })

  it.each([
    ['a word in a call', "emit('select')"],
    ['a word in a method', "bus.styled('select'); el.addEventListener('select', pick)"],
    ['a kind', "const e = { kind: 'select', type: 'select' }"],
    ['a prop that holds no tag', '<Field kind="select" value={v()} />'],
    ['a member of something else', 'db.select("x")'],
    ['a computed member', 'styled[select]'],
    ['another tag', "const S = styled('div')``; const A = () => h('option', { value: 'select' })"],
    ['a name in the wrong place', "const A = () => h(Field, 'select')"],
    ['a function that is renamed', "import { styled as s } from '@pyreon/styler'\ns.div``; t('select')"],
    ['h() without a value', "const A = () => h('select', { name: 'x' }, kids)"],
    ['h() without props', "const A = () => [h('select'), h('select', null, kids)]"],
    ['a tag without a value', '<Element tag="select" name="x" />'],
    ['a comment and a string', "// styled('select')\nconst code = `styled('select')`"],
  ])('not for %s', (_name, source) => {
    expect(hooks(source)).toEqual([])
  })
})

describe('an <input> that is made from its name', () => {
  it.each([
    ['a component that is used as a range', '<Volume type="range" min={0} max={max()} value={v()} />'],
    ['a member that is used as a range', '<Ui.Volume type="range" value={v()} max="200" />'],
    ['a component that is used as a range, with a spread', '<Volume {...p} type="range" />'],
    ['h() of a component as a range', "h(Volume, { type: 'range', value: v, max: 200 })"],
    ['attrs of a range', "const I = Base.attrs({ tag: 'input', type: 'range' })"],
    ['attrs with a type that can change', "const I = Base.attrs((p) => ({ tag: 'input', type: p.type }))"],
    ['h() of a range with a limit behind the value', "h('input', { type: 'range', value: 150, max: 200 })"],
    ['h() of a range with a spread', "h('input', { type: 'range', ...p })"],
    ['h() with a type that can change', "h('input', { type, value })"],
    ['a range by its tag', '<Element tag="input" type="range" value={v()} max={max()} />'],
  ])('%s', (_name, source) => {
    expect(hooks(source)).toEqual(LIMITS)
  })

  it.each([
    // Most apps style a text field, and an app with a range writes the type where it uses it.
    ["styled('input')", "const I = styled('input')`color: red;`"],
    ['styled.input', 'const I = styled.input`color: red;`'],
    ["kinetic('input')", "const I = kinetic('input')"],
    ['attrs without a type', "const I = Base.attrs({ tag: 'input', block: true })"],
    ['a component that is used as a text field', '<Field type="email" value={v()} max={3} />'],
    ['a component with a type that can change', '<Field type={type()} value={v()} max={max()} />'],
    ['a component that is used as a range with fixed limits before the value', '<Volume type="range" min="0" max="200" value={v()} />'],
    ['a component that is used as a range without a value', '<Volume type="range" max={max()} />'],
    ['another element with this type', '<div type="range" value={v()} max={max()} />'],
    ['attrs of a text field', "const I = Base.attrs({ tag: 'input', type: 'number' })"],
    ['attrs of a password that can be shown', "const I = Base.attrs((p) => ({ tag: 'input', type: p.on ? 'text' : 'password' }))"],
    // It could carry `type: 'range'`, but this is how most fields are written.
    ['h() with props from elsewhere', "h('input', form.register('mail'))"],
    ['h() with a spread', "h('input', { class: 'x', ...form.register('mail') })"],
    ['h() of a text field', "h('input', { type: 'email', value: v, max: 3 })"],
    ['h() of a range with fixed limits before the value', "h('input', { type: 'range', min: -5, max: 200, value: v })"],
    ['a text field by its tag', '<Element tag="input" value={v()} onInput={set} />'],
    ['a tag with a spread', '<Element tag="input" {...form.register("mail")} />'],
    ['a word', "emit('input'); on.input(() => {}); el.addEventListener('input', f)"],
  ])('not for %s', (_name, source) => {
    expect(hooks(source)).toEqual([])
  })
})

it('a tag that can be both turns on both', () => {
  expect(hooks("const F = Base.attrs({ tag: many ? 'select' : 'input', type })")).toEqual(['trackInputLimits', 'trackSelectOptions'])
})

describe('controlSetup: the lines for a script that is not compiled', () => {
  const setup = (source: string): string => controlSetup(parseSync('a.ts', source).program)

  it('are the ones of the JSX transform', () => {
    const source = "export const F = Base.attrs({ tag: many ? 'select' : 'input', type })"
    expect(transformJSX_JS(source, 'a.tsx').code.split('\n').slice(0, -1).toSorted()).toEqual(setup(source).split('\n').slice(0, -1).toSorted())
  })

  it('are none without a control', () => {
    expect(setup("export const Box = styled('div')``\nemit('select', [, null])")).toBe('')
  })

  // A script is parsed only when `mayHaveControls` says so: a source it misses loses its lines.
  it.each([
    "export const Select = styled('select')``",
    'export const Area = styled.textarea``',
    'const tag = "input"\nexport const F = Base.attrs({ tag: "input" })',
    'export const F = Base.attrs({ tag: `select` })',
    ...[...FIELD_COMPONENTS].map((name) => `export { ${name} } from '@pyreon/new'`),
  ])('may be there: %s', (source) => {
    expect(setup(source)).not.toBe('')
    expect(mayHaveControls(source)).toBe(true)
  })

  it.each([
    "import { signal } from '@pyreon/reactivity'\nexport const count = signal(0)",
    "import { Field } from './ui'\nexport const A = Field",
    "export const Box = styled('div')``",
  ])('are not looked for: %s', (source) => {
    expect(mayHaveControls(source)).toBe(false)
  })
})
