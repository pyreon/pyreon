/**
 * Which modules turn on the runtime's handling of an `<input>` whose `type`,
 * `min`, `max` or `step` can change its value (`trackInputLimits()`): only those
 * with such an `<input>`, so that a plain field costs an app nothing. Both
 * backends, byte for byte.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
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

const HOOK = 'import { trackInputLimits as _$trackInputLimits } from "@pyreon/runtime-dom";\n_$trackInputLimits();\n'

/** How often the module of `jsx` installs the hook, after both backends agreed on its code. */
function installs(jsx: string, ssr = false): number {
  const src = `const A = (p) => ${jsx}`
  const { code } = transformJSX_JS(src, 'a.tsx', { ssr })
  if (native) expect(native(src, 'a.tsx', ssr, null).code).toBe(code)

  return code.split(HOOK).length - 1
}

describe('an <input> whose limits can change its value turns on the handling', () => {
  it.each([
    ['a max that can change', '<input type="range" max={max()} value={v()} />'],
    ['a max that is a name', '<input type="range" max={MAX} value={v()} />'],
    ['a max behind the value', '<input type="range" value={v()} max="200" />'],
    ['a type behind the value', '<input min="0" max="200" value={v()} type="range" />'],
    ['a min and a step, in a template', '<p><input type="range" value={v()} min={-9} step={s()} /></p>'],
    ['defaultValue', '<input type="range" defaultValue={v} max={200} />'],
    ['the type in capitals, in a cast', "<input value={v()} type={'RANGE' as const} max={9} />"],
    ['a type that can change', '<input type={type()} value={v()} />'],
    ['a type that is a function', '<input type={() => type()} value={v()} />'],
    ['a type that can become a range', "<input type={on() ? 'text' : 'range'} value={v()} />"],
    ['a range with a spread, which may carry the value and the limits', '<input type="range" {...form.register("size")} />'],
    ['a spread before the type of a range', '<input {...p} type="range" />'],
    ['a spread beside a type that can change', '<input type={type()} {...p} />'],
    ['an <input> inside a prop', '<Field icon={<input type="range" {...p} />} />'],
  ])('%s', (_name, jsx) => {
    expect(installs(jsx)).toBe(1)
    expect(installs(jsx, true)).toBe(0)
  })

  it('once for the module, beside the one of a select', () => {
    const jsx = '<p><input type="range" {...p} /><input type={t()} {...q} /><select value={v()} /></p>'
    expect(installs(jsx)).toBe(1)
    expect(transformJSX_JS(jsx, 'a.tsx').code).toContain('_$trackSelectOptions();\n')
  })
})

it.each(['trackInputLimits', 'trackSelectOptions', '_selectWait'])('an app may import %s itself in the same module', (name) => {
  const src = `import { ${name} } from '@pyreon/runtime-dom'
${name}()
export const A = () => <p><input type="range" value={v()} max={m()} /><select value={v()} /></p>`
  const { code } = transformJSX_JS(src, 'a.tsx')
  // A name declared twice is an error that only the semantic pass finds.
  expect(parseSync('a.tsx', code, { showSemanticErrors: true }).errors, code).toEqual([])
  if (native) expect(native(src, 'a.tsx', false, null).code).toBe(code)
})

describe('every other <input> costs nothing', () => {
  it.each([
    ['a text field', '<input value={v()} onInput={set} />'],
    ['a checkbox', '<input type="checkbox" checked={on()} />'],
    ['a range with fixed limits before the value', '<input type="range" min={-5} max={(200 as number)} step="0.5" value={v()} />'],
    ['a range without a value', '<input type="range" max={max()} />'],
    ['a number field, which is never cut', '<input type="number" value={v()} max={max()} />'],
    ['a type that can change, without a value', '<input type={type()} />'],
    ['a password that can be shown', "<input type={on() ? 'text' : 'password'} value={v()} />"],
    // It could carry `type: 'range'`, but this is how most fields are written.
    ['a spread', '<input {...form.register("mail")} />'],
    ['a spread on a field of another type', '<p><input type="email" {...form.register("mail")} /><input {...p} type="checkbox" /></p>'],
    ['a spread on another element', '<p><textarea {...p} /><button {...p}>x</button></p>'],
    ['a component', '<Input {...p} type={type()} value={v()} />'],
    ['h() of a text field', "h('input', { type: 'text', value: 150, max: 200 })"],
  ])('%s', (_name, jsx) => {
    expect(installs(jsx)).toBe(0)
  })
})

it('both backends agree on every order of three attributes', () => {
  const attrs = ['value={v()}', 'defaultValue="5"', 'type="range"', 'type={`RANGE`}', 'type="text"', 'type={t()}', "type={a ? 'text' : ('password')}",
    'type', 'max={9}', 'max={9n}', 'max={+("9")}', 'min={-(9 as number)}', 'min={(m)}', 'step={true}', 'a:type={t()}', '{...p}']
  let count = 0
  for (const a of attrs) for (const b of attrs) for (const c of attrs) count += installs(`<input ${a} ${b} ${c} />`)
  // Neither always nor never.
  expect(count).toBeGreaterThan(300)
  expect(count).toBeLessThan(attrs.length ** 3 - 500)
})
