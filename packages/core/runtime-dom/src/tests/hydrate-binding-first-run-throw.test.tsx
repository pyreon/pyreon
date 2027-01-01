/**
 * A compiled text or attribute binding whose FIRST client run throws during
 * hydration, with no ErrorBoundary around it: the server's DOM stays as it is.
 * The binding is disposed when its first run throws (as the `h()` path already
 * behaved), so data that arrives later does not update that DOM, and nothing
 * stays subscribed after unmount. SSR through the compiled SSR emit, hydration
 * through the compiled client emit of the same source.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

type Backend = (source: string, ssr: boolean) => string

const backends: [string, Backend][] = [
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'throw.tsx', ssr ? { ssr: true } : {}).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'throw.tsx', ssr, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Record<string, unknown> = { bindPolymorphicText }

for (const ns of [reactivity, core, server, dom] as Record<string, unknown>[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

function compileApp(compile: Backend, source: string, S: Record<string, unknown>, ssr: boolean) {
  const out = compile(source, ssr)
  const body = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  // S's components are also plain identifiers: a member tag (`<Panel/>`)
  // is an eager property read, so a branch holding one is not lowered.
  const scope = { ...RUNTIME, ...S, S }

  return { App: new Function(...Object.keys(scope), `${body}\nreturn App`)(...Object.values(scope)) as () => unknown, out }
}

const strip = (html: string) => html.replace(/<!--[^>]*-->/g, '')

/** A part of a component that fails while the page hydrates, and works again later. */
const PARTS: Record<string, string> = {
  'a condition': `{S.tab() === 'a' ? <p>{S.bad()}</p> : 'other'}`,
  'a condition with an attribute': `{S.tab() === 'a' ? <p title={S.bad()}>x</p> : 'other'}`,
  'a condition between others': `<b>1</b>{S.tab() === 'a' ? <p>{S.bad()}</p> : 'other'}<i>2</i>`,
  'a function': `{() => S.tab() === 'a' ? <p>{S.bad()}</p> : 'other'}`,
  'several nodes': `{() => S.tab() === 'a' ? <><u>{S.live()}</u><p>{S.bad()}</p></> : 'other'}`,
  'Show': `<Show when={() => S.tab() === 'a'} fallback="other"><p>{S.bad()}</p></Show>`,
  'a list': `{() => S.tab() === 'a' ? <For each={[1, 2, 3]} by={(id) => id}>{(id) => <p>{id === 2 ? S.bad() : S.live()}</p>}</For> : 'other'}`,
  'a map': `{S.tab() === 'a' ? [1, 2, 3].map((id) => <p>{id === 2 ? S.bad() : S.live()}</p>) : 'other'}`,
}

async function worksAgain(compile: Backend, part: string): Promise<void> {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const src = `const App = () => <main>${part}</main>`
  const page = (state: Record<string, unknown>, ssr: boolean) => core.h(compileApp(compile, src, state, ssr).App as never, null)
  const fromServer = (tab: string, live: string) => renderToString(page({ tab: () => tab, live: () => live, bad: () => 'x' }, true) as never)
  const [tab, live, isBroken] = [signal('a'), signal('n'), signal(true)]
  const bad = () => {
    if (isBroken()) throw new Error('bad')

    return 'x'
  }
  const host = document.body.appendChild(document.createElement('div'))
  host.innerHTML = await fromServer('a', 'n')
  const stop = dom.hydrateRoot(host, page({ tab, live, bad }, false))
  const expectPage = async () => expect(strip(host.innerHTML)).toBe(strip(await fromServer(tab(), live())))
  await expectPage()
  tab.set('b')
  await expectPage()
  isBroken.set(false)
  tab.set('a')
  await expectPage()
  live.set('m')
  await expectPage()
  tab.set('b')
  await expectPage()
  stop()
  expect(strip(host.innerHTML)).toBe('')
  expect([_hasSubscribers(isBroken), _hasSubscribers(tab)]).toEqual([false, false])
}

afterEach(() => {
  document.body.innerHTML = ''
  setErrorHandler(() => {})
  vi.restoreAllMocks()
})

for (const [name, compile] of backends) {
  describe(`a compiled binding whose first client run throws during hydration (${name})`, () => {
    for (const [label, src, server, late] of [
      ['text', `const Inner = () => <p>{S.data().name}</p>\nconst App = () => <div><Inner /></div>`, '<div><p>srv</p></div>', 'late'],
      ['attribute', `const Inner = () => <p title={S.data().name}>x</p>\nconst App = () => <div><Inner /></div>`, '<div><p title="srv">x</p></div>', 'late'],
    ] as const) {
      it(`${label}, no ErrorBoundary: the server DOM stays and nothing stays subscribed`, async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setErrorHandler(() => {})
        const html = await renderToString(
          core.h(compileApp(compile, src, { data: signal<{ name: string } | null>({ name: 'srv' }) }, true).App as never, null) as never,
        )
        const host = document.createElement('div')
        host.innerHTML = html
        document.body.appendChild(host)
        const data = signal<{ name: string } | null>(null)
        const dispose = dom.hydrateRoot(host, core.h(compileApp(compile, src, { data }, false).App as never, null))
        expect(strip(host.innerHTML)).toBe(server)
        // Before: the subscription left by the failed first run updated the
        // server's DOM when the data arrived, and outlived the unmount.
        expect(_hasSubscribers(data)).toBe(false)
        data.set({ name: late })
        expect(strip(host.innerHTML)).toBe(server)
        dispose()
        expect(_hasSubscribers(data)).toBe(false)
      })
    }

    it.each(Object.entries(PARTS))('%s that works again later: nothing of the server is left beside it', (_label, part) => worksAgain(compile, part))
  })
}
