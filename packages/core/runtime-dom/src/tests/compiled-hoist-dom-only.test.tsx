/**
 * A component written as a whole `{…}` child, compiled by the real backends,
 * loaded as a module and mounted (#5363).
 *
 * The transform moves static JSX to a constant at the top of the module. It
 * used to move component elements too, and a component's name is bound where
 * the element is written: a prop, a local, a `const` further down the file. The
 * module then threw while it loaded, or, when the file also imports a component
 * of the same name, rendered that one without any error. Only DOM elements move
 * now.
 *
 * Each source runs as one function body, in order, so a constant that reads a
 * later `const` throws here as it does in a real module.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import * as template from '../template'

type Backend = (source: string) => string

const backends: [string, Backend][] = [['JavaScript', (source) => transformJSX_JS(source, 'hoist.tsx').code]]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'hoist.tsx', false, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = {}

for (const ns of [reactivity, core, template, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k)) RUNTIME[k] = v
}

/** What the file imports: bound for the whole module. */
const imported: core.ComponentFn = () => core.h('i', null, 'imported')

const mark: core.ComponentFn<{ size?: string }> = (p) => core.h('i', null, `mine${p.size ?? ''}`)

/** Load the compiled module, mount its `App` with `props`, and return the HTML without marker comments. */
function render(compiled: string, props: Record<string, unknown>): string {
  const body = transformSync(compiled.replace(/^import\s.*$/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const scope = { ...RUNTIME, Imported: imported }
  const App = new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope)) as core.ComponentFn
  const host = document.createElement('div')
  document.body.appendChild(host)
  dom.mount(core.h(App, props), host)

  return host.innerHTML.replace(/<!--[^>]*-->/g, '')
}

const OWN = `const Icon = (p) => <i>mine{p.size}</i>`

// [label, the module, the props `App` gets, the HTML]
const CASES: Array<[string, string, Record<string, unknown>, string]> = [
  ['a const declared above', `${OWN}\nexport const App = () => <div>{<Icon size="1" />}</div>`, {}, '<div><i>mine1</i></div>'],
  ['a const declared below', `export const App = () => <div>{<Icon size="1" />}</div>\n${OWN}`, {}, '<div><i>mine1</i></div>'],
  ['a let', `let Icon = (p) => <i>mine</i>\nexport const App = () => <div>{<Icon />}</div>`, {}, '<div><i>mine</i></div>'],
  ['a member of a const', `${OWN}\nconst ui = { Icon }\nexport const App = () => <div>{<ui.Icon size="1" />}</div>`, {}, '<div><i>mine1</i></div>'],
  ['a destructured prop', `export const App = ({ Icon }) => <div>{<Icon size="1" />}</div>`, { Icon: mark }, '<div><i>mine1</i></div>'],
  ['a member of a local', `export const App = (props) => { const ui = props.ui; return <div>{<ui.Icon />}</div> }`, { ui: { Icon: mark } }, '<div><i>mine</i></div>'],
  ['a local', `export const App = (props) => { const Icon = props.icon; return <div>{<Icon />}</div> }`, { icon: mark }, '<div><i>mine</i></div>'],
  ['a callback parameter', `export const App = (props) => <ul>{props.icons.map((Icon) => <li>{<Icon />}</li>)}</ul>`, { icons: [mark, imported] }, '<ul><li><i>mine</i></li><li><i>imported</i></li></ul>'],
  ['inside a static DOM element', `export const App = ({ Icon }) => <div>{<span><Icon /></span>}</div>`, { Icon: mark }, '<div><span><i>mine</i></span></div>'],
  ['inside a static fragment', `export const App = ({ Icon }) => <div>{<><Icon /></>}</div>`, { Icon: mark }, '<div><i>mine</i></div>'],
  ['two levels down', `export const App = ({ Icon }) => <div>{<p class="a"><span>x<Icon /></span></p>}</div>`, { Icon: mark }, '<div><p class="a"><span>x<i>mine</i></span></p></div>'],
  ['in a template with siblings', `export const App = ({ Icon }) => <div class="box"><b>a</b>{<Icon />}<b>c</b></div>`, { Icon: mark }, '<div class="box"><b>a</b><i>mine</i><b>c</b></div>'],
  ['in a component', `const Box = (p) => <section>{p.children}</section>\nexport const App = ({ Icon }) => <Box>{<Icon />}</Box>`, { Icon: mark }, '<section><i>mine</i></section>'],
  ['in a fragment', `export const App = ({ Icon }) => <>{<Icon />}</>`, { Icon: mark }, '<i>mine</i>'],
  // Wrong without an error: `Imported` is bound at module scope as well.
  ['a prop named like an import', `export const App = ({ Imported }) => <div>{<Imported />}</div>`, { Imported: mark }, '<div><i>mine</i></div>'],
  // Controls.
  ['an import', `export const App = () => <div>{<Imported />}</div>`, {}, '<div><i>imported</i></div>'],
  ['static DOM', `export const App = () => <div>{<span class="a">x</span>}</div>`, {}, '<div><span class="a">x</span></div>'],
]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a component as a whole {…} child renders the component bound where it is written', () => {
  it('both backends are exercised wherever the job builds the binary', () => {
    // This package types `process.env` as `{ NODE_ENV }` only.
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    if (env?.PYREON_REQUIRE_NATIVE_COMPILER) expect(backends.map(([n]) => n)).toEqual(['JavaScript', 'Rust'])
  })

  for (const [name, compile] of backends) {
    describe(name, () => {
      it.each(CASES)('%s', (_, source, props, html) => {
        expect(render(compile(source), props)).toBe(html)
      })

      it('still creates static DOM once, at module scope', () => {
        expect(compile(CASES.at(-1)![1])).toContain('const _$h0 = /*@__PURE__*/ <span class="a">x</span>;')
      })
    })
  }
})
