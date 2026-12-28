/**
 * An island and the elements around it are rendered where they are placed
 * (#5433, #5517): each reads the provider around it there, for two requests that
 * stream at the same time. The plain server render (`ssrTemplate` off) is the
 * reference. `el` is a function: a `const` element that calls something reads the
 * provider around its JSX.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as runtime from '@pyreon/runtime-server'
import { island } from '@pyreon/server'
import { transformWithOxc } from 'vite'
import { expect, it } from 'vitest'

const SOURCE = `
const T = createContext('light')
const Theme = (p) => { provide(T, p.v); return <>{p.children}</> }
const read = () => useContext(T)
const Inside = (p) => { const el = <em>{read()}</em>; return <div>{p.name}{el}</div> }
const Isle = island(() => Promise.resolve({ default: Inside }), { name: 'Isle' })
const App = (p) => {
  const el = () => <p>{read()}</p>
  const around = <span><Isle name="b" />{read()}</span>
  return <Theme v={p.v}><section>{el}<Isle name="a" /></section>{around}</Theme>
}
`

async function build(ssrTemplate: boolean): Promise<core.ComponentFn<{ v: string }>> {
  const code = transformJSX(SOURCE, 'isle.tsx', { ssr: true, ssrTemplate }).code.replace(/^import[^\n]*\n/gm, '')
  const js = await transformWithOxc(code, 'isle.jsx', { jsx: { runtime: 'classic', pragma: 'h', pragmaFrag: 'Fragment' } })
  const scope = { ...core, ...runtime, island }

  return new Function(...Object.keys(scope), `${js.code}\nreturn App`)(...Object.values(scope)) as core.ComponentFn<{
    v: string
  }>
}

async function readAll(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

const request = (App: core.ComponentFn<{ v: string }>, v: string): Promise<string> =>
  runtime.runWithRequestContext(() => readAll(runtime.renderToStream(core.h(App, { v }))), {})

it('gives an island and its neighbours the provider they are placed in', async () => {
  const [plain, templates] = await Promise.all([build(false), build(true)])
  const pages = await Promise.all(['A', 'B'].map((v) => request(templates, v)))
  expect(pages).toEqual(await Promise.all(['A', 'B'].map((v) => request(plain, v))))
  const shown = pages.map((html) => html.replace(/<!--[^>]*-->/g, '').replace(/<pyreon-island[^>]*>/g, '<isle>'))
  const page = '<section><p>?</p><isle><div>a<em>?</em></div></pyreon-island></section><span><isle><div>b<em>?</em></div></pyreon-island>?</span>'
  expect(shown).toEqual([page.replaceAll('?', 'A'), page.replaceAll('?', 'B')])
})
