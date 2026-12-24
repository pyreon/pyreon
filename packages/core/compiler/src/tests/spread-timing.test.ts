/**
 * When the content of a component reads a spread: at its mount, or where the JSX stands.
 *
 * What a spread, a getter or a prop runs is not known: it may be a hook, which needs the setup
 * around the JSX, or need a value that is there only at the mount (`<Show when={user}>`). So the
 * element is made when 0.59 made it (`wasLateIn059` in jsx.ts): at its mount if it was a
 * template (`_tpl(…, 1)`). The tables are what 0.59 did: what gets a template may change, these
 * rows may not.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type Compile = (source: string, templatize: boolean, ssr?: boolean, ssrTemplate?: boolean) => string

const inJs: Compile = (source, templatizeComponentChildren, ssr = false, ssrTemplate = false) =>
  transformJSX_JS(source, 'a.tsx', { ssr, ssrTemplate, templatizeComponentChildren }).code

const backends: [name: string, compile: Compile][] = [['JavaScript', inJs]]
let inRust: Compile | null = null

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  inRust = (source, templatize, ssr = false, ssrTemplate = false) =>
    native.transformJsx(source, 'a.tsx', ssr, null, false, undefined, ssrTemplate, templatize).code
  backends.push(['Rust', inRust])
} catch {
  // The JavaScript backend runs without the optional addon.
}

const ATTRS: [late: boolean, attrs: string][] = [
  [true, '{...f(x)}'],
  [true, 'id="a" {...f(x)}'],
  [true, 'title={g(x)} {...f(x)}'],
  [true, '{...a} {...f(x)}'],
  [true, '{...f(x)} {...a}'],
  [true, 'onClick={h} {...f(x)}'],
  [true, 'ref={r} {...f(x)}'],
  [true, 'style={{ top: 1 }} {...f(x)}'],
  [false, '{...f(x)} id="a"'],
  [false, 'id="a" {...f(x)} title={g(x)}'],
  [false, 'key="k" {...f(x)}'],
  [false, '{...f(x)} key={k}'],
  [false, 'innerHTML="b" {...f(x)}'],
  [false, 'icon={<i />} {...f(x)}'],
  [false, '{...f(<i />)}'],
]

/** `'absorbs'`: with `templatizeComponentChildren`, which `@pyreon/vite-plugin` turns on. */
const CHILDREN: [late: boolean | 'absorbs', children: string][] = [
  [true, ''],
  [true, 'x'],
  [true, '{y}'],
  [true, '<i>b</i>'],
  [true, '<i key={k}>b</i>'],
  [true, '{c ? <i /> : <Icon />}'],
  ['absorbs', '<Icon />'],
  ['absorbs', '<i /><Icon />'],
  ['absorbs', '<><Icon /></>'],
  [false, '<Icon />x'],
  [false, '{<i />}'],
  [false, '<i {...a} />'],
  [false, '<i {...a}>b</i>'],
]

/** Where an element with a component in it is made at the mount. Without one, it is in all of them. */
const PLACES: [holdsComponent: boolean, place: string][] = [
  [true, '<C>EL</C>'],
  [true, '<C>\n  EL\n</C>'],
  [true, '<C.D>EL</C.D>'],
  [true, '<C><div>EL</div></C>'],
  [true, '<C><div><i />EL</div></C>'],
  [false, '<C>EL<i /></C>'],
  [false, '<C>x EL</C>'],
  [false, '<C>{/* c */}EL</C>'],
  [false, '<C><>EL</></C>'],
  [false, '<C><div><>EL</></div></C>'],
]

const SPREADS = ['{...a}', '{...s()}', '{...props.a}', '{...{ title: s(), onClick: () => f() }}', '{...(s() ? a : b)}', '{...s?.()}', '{...s(1)}', '{...new F()}', '{...f`x`}', '{...o.f?.()}', '{...(f)()}', '{...{ title: f() }}']

/** Made at its mount: with a template of its own, or as `_lateNode`. */
const isLate = (code: string): boolean => /_lateNode\(\(\) => (?:_liveSpread\()?<p |_tpl\("<p[ >]/.test(code)
const App = (jsx: string): string => `const App = (props) => ${jsx}`

describe.each(backends)('an element with a spread in a component (%s)', (_, compile) => {
  it.each(ATTRS)('at the mount: %s, for %s', (late, attrs) => {
    expect(isLate(compile(App(`<C><p ${attrs}>x</p></C>`), true))).toBe(late)
    expect(isLate(compile(App(`<C><p ${attrs} /></C>`), true)), 'without children').toBe(false)
  })

  it.each(CHILDREN)('at the mount: %s, around %s', (late, children) => {
    for (const templatize of [true, false]) {
      expect(isLate(compile(App(`<C><p {...f(x)}>${children}</p></C>`), templatize))).toBe(late === 'absorbs' ? templatize : late)
    }
  })

  it.each(PLACES)('at the mount with a component: %s, in %s', (late, place) => {
    expect(isLate(compile(App(place.replace('EL', '<p {...f(x)}>x</p>')), true))).toBe(true)
    expect(isLate(compile(App(place.replace('EL', '<p {...f(x)}><Icon /></p>')), true)), 'with a component').toBe(late)
  })

  it.each(SPREADS)('is no matter of what is in the spread: %s', (spread) => {
    const source = "import { signal } from '@pyreon/reactivity'\nconst s = signal({})\n"
    expect(isLate(compile(source + App(`<C><p ${spread}>x</p></C>`), true))).toBe(true)
    expect(isLate(compile(source + App(`<C><p ${spread} id="a">x</p></C>`), true)), 'with an attribute behind it').toBe(false)
  })

  // A component reads its children (`extractDocumentTree`) and sees no component in a template.
  // Without a spread, 0.59 put it in the template of the `<div>` around it, through a fragment too.
  it.each(PLACES)('without a spread, with a component, in a template or not: %s, %s', (late, place) => {
    const isInTemplate = /_tpl\("[^"]*<p /.test(compile(App(place.replace('EL', '<p><Icon /></p>')), true))
    expect(isInTemplate).toBe(late || place.includes('<div>'))
  })
})

describe.runIf(inRust)('both backends compile the same', () => {
  const CALLS = ['f(x)', '(f)(x)', 'o.f()', 'o?.f?.()', 'o["f"]()', 'f!()', 'new f()', 's()', '(s)()', 's?.()', 'f`x`', 'c ? f() : a', '(0, f)()', 'n++', 'f(n++)', '`${n}`']
  const SHAPES = ['{ get a() { return f() } }', '() => f()', '<i {...f()} />', '<Icon x={f()} />', '[f()]', 'o.f.a', 'f() as T', 'class { a = f() }']
  const ELEMENTS = [
    '<b title={X}>x</b>',
    '<b {...X}>x</b>',
    '<b {...X} />',
    '<b {...X} id="a">x</b>',
    '<b key={X}>x</b>',
    '<b key={X} title={X} {...a}>{X}</b>',
    '<b onClick={X} {...a}>x</b>',
    '<b {...a} style={X} />',
    '<p {...a}><b {...X} /></p>',
    '<p {...a} id="a"><Icon {...X} /></p>',
    '<p {...a}>{X}</p>',
    '<p><b key={X} title={X} /></p>',
    '<p title={X}><Icon {...X} /></p>',
    '<p><b><Icon /></b>{X}</p>',
  ]
  const PLACED = ['<C>EL</C>', '<C>{EL}</C>', '<C><>EL</></C>', '<C><div>EL</div></C>', '<C icon={EL} />', '<C>{c ? EL : null}</C>', '<C>{l.map((r) => EL)}</C>', '<C>x{n}EL</C>', '<div>EL</div>', 'EL']

  it.each([...CALLS, ...SHAPES])('%s', (value) => {
    for (const element of ELEMENTS) {
      for (const place of PLACED) {
        const jsx = place.replace('EL', () => element.replaceAll('X', () => value))
        const source = `import { signal } from '@pyreon/reactivity'\nconst s = signal({})\nexport const App = (props) => { let n = 0; return ${jsx} }\n`
        for (const [templatize, ssr, ssrTemplate] of [[true, false, false], [false, false, false], [false, true, false], [false, true, true]] as const) {
          expect(inRust!(source, templatize, ssr, ssrTemplate), jsx).toBe(inJs(source, templatize, ssr, ssrTemplate))
        }
      }
    }
  })
})
