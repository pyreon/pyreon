/**
 * A collapsed element (`<Button>Save</Button>` compiled to `_rsCollapse(…)`) is an
 * element like any other: built where it is mounted, once per mount, and its plain
 * condition is the one of the place where the JSX stands.
 */
import { createRequire } from 'node:module'
import { rocketstyleCollapseKey, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { For, h, Show } from '@pyreon/core'
import { signal, type Signal } from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import { _rsCollapse, _rsCollapseDyn, _rsCollapseDynH, _rsCollapseH, mount } from '../index'

const HTML = '<button>Save</button>'
const CLASSES = ['light', 'dark', 'light-b', 'dark-b']

const HELPERS: [string, (dark: Signal<boolean>) => unknown][] = [
  ['_rsCollapse', (dark) => _rsCollapse(HTML, 'light', 'dark', () => dark())],
  ['_rsCollapseH', (dark) => _rsCollapseH(HTML, 'light', 'dark', () => dark(), { onFocus: () => {} })],
  ['_rsCollapseDyn', (dark) => _rsCollapseDyn(HTML, CLASSES, () => 0, () => dark())],
  ['_rsCollapseDynH', (dark) => _rsCollapseDynH(HTML, CLASSES, () => 0, () => dark(), { onFocus: () => {} })],
]

const open: (() => void)[] = []

function show(root: unknown): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  open.push(mount(root as never, host))

  return host
}

const classes = (host: HTMLElement): string[] => [...host.querySelectorAll('button')].map((b) => b.className)

afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.innerHTML = ''
})

describe.each(HELPERS)('a collapsed element that is a value: %s', (_, make) => {
  it('leaves nothing behind when it is never shown', () => {
    const dark = signal(false)
    show(h(Show, { when: true, fallback: make(dark) as never }, h('i', null)))
    expect(dark.debug().subscriberCount).toBe(0)
  })

  it('follows the mode after it was hidden and shown again', () => {
    const [dark, on] = [signal(false), signal(false)]
    const host = show(h('main', null, h(Show, { when: () => on(), fallback: make(dark) as never }, h('i', null))))
    expect(classes(host)).toEqual(['light'])
    on.set(true)
    expect(dark.debug().subscriberCount).toBe(0)
    on.set(false)
    dark.set(true)
    expect(classes(host)).toEqual(['dark'])
  })

  it('is two elements when it is used in two places', () => {
    const dark = signal(false)
    const button = make(dark) as never
    const host = show(h('main', null, h('p', null, button), h('p', null, button)))
    dark.set(true)
    expect(classes(host)).toEqual(['dark', 'dark'])
  })
})

/** Both backends, with a `Btn` whose two states are resolved. */
const site = (name: string) => ({ templateHtml: HTML, lightClass: name, darkClass: `${name}-dark`, rules: [], ruleKey: name })
const sites = Object.fromEntries(['on', 'off'].map((state) => [rocketstyleCollapseKey('Btn', { state }, 'Save'), site(state)]))
const modeContext = { name: 'context', source: '@pyreon/ui-core' }

const backends: [string, (source: string) => string][] = [
  [
    'JavaScript',
    (source) =>
      transformJSX_JS(source, 'collapse.tsx', {
        templatizeComponentChildren: true,
        collapseRocketstyle: { candidates: new Set(['Btn']), sites: new Map(Object.entries(sites)), modeContext },
      }).code,
  ],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (...args: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'collapse.tsx', false, null, false, { candidates: ['Btn'], sites, modeContext }, false, true).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const SCOPE: Record<string, unknown> = {
  ...core,
  ...dom,
  signal,
  Card: (p: { children: unknown }) => h('div', null, p.children as never),
  __pyrCtx: () => () => ({ mode: 'light' }),
  __pyrUi: {},
  __rsSheet: { injectRules: () => {} },
  __rsCollapse: _rsCollapse,
  __rsCollapseDyn: _rsCollapseDyn,
  __rsCollapseH: _rsCollapseH,
  __rsCollapseDynH: _rsCollapseDynH,
}

const CASES: [label: string, body: string, want: string[]][] = [
  ['a const', `let n = 1; const el = <Btn state={n > 1 ? 'on' : 'off'}>Save</Btn>; n = 2; return <div>{el}</div>`, ['off']],
  ['a counter in a loop', `const out = []; let n = 0; while (n < 3) { out.push(<Btn state={n % 2 ? 'on' : 'off'}>Save</Btn>); n++ } return <div>{out}</div>`, ['off', 'on', 'off']],
  ['a counter in a keyed .map()', `let n = 0; return <div>{[1, 2].map((k) => { n++; return <Btn key={k} state={n > 1 ? 'on' : 'off'}>Save</Btn> })}</div>`, ['off', 'on']],
  ['in an element', `let n = 1; const el = <p><Btn state={n > 1 ? 'on' : 'off'}>Save</Btn></p>; n = 2; return <div>{el}</div>`, ['off']],
  ['the child of a component', `let n = 1; const el = <Card><Btn state={n > 1 ? 'on' : 'off'}>Save</Btn></Card>; n = 2; return el`, ['off']],
  ['with a handler', `let n = 1; const el = <Btn state={n > 1 ? 'on' : 'off'} onFocus={() => {}}>Save</Btn>; n = 2; return <div>{el}</div>`, ['off']],
  // As the prop of the component it stands for: with the JSX, also as a direct child.
  ['a value that is gone when it is shown', `let u = { ok: true }; const on = signal(false); queue(() => { u = null; on.set(true) }); return <Show when={() => on()}><Btn state={u.ok ? 'on' : 'off'}>Save</Btn></Show>`, ['on']],
  ['a live condition', `const on = signal(false); queue(() => on.set(true)); const el = <Btn state={on() ? 'on' : 'off'}>Save</Btn>; return <div>{el}</div>`, ['on']],
]

describe.each(backends)('the condition of a collapsed element (%s)', (_, compile) => {
  it.each(CASES)('%s', (_label, body, want) => {
    const code = compile(`const App = () => { ${body} }`)
    if (!body.includes('key=')) expect(code).toContain('__rsCollapseDyn')
    const js = transformSync(code.replace(/^import[^\n]*\n/gm, ''), { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
    let later = () => {}
    const scope: Record<string, unknown> = {
      ...SCOPE,
      queue: (run: () => void) => void (later = run),
      Btn: (p: { state: string }) => h('button', { class: () => p.state }, 'Save'),
      For,
    }
    const names = Object.keys(scope).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name))
    const App = new Function(...names, `${js}\nreturn App`)(...names.map((name) => scope[name])) as () => unknown
    const host = show(h(App as never, {}))
    later()
    expect(classes(host)).toEqual(want)
  })
})
