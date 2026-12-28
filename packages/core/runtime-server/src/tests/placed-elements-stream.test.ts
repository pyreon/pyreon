/**
 * The only child of a component is rendered where it is placed (#5433), in a stream too:
 * under the providers around it there, for the request it belongs to, also when a
 * `<Suspense>` boundary resolves after the shell is sent. With string templates one of
 * several children and an element that is kept are written where their JSX stands, as in
 * 0.59, so they read the context there.
 *
 * Every page is rendered for three requests at the same time, each with its own
 * provider value and its own delay, through both compiler backends. The plain
 * server render (`ssrTemplate` off) is the reference.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { transformSync } from 'esbuild'
import * as server from '../index'

type Compile = (source: string, templates: boolean) => string
type App = core.ComponentFn<{ v: string; ms: number }>

const backends: [string, Compile][] = [
  ['JavaScript', (source, ssrTemplate) => transformJSX_JS(source, 'placed.tsx', { ssr: true, ssrTemplate }).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source, templates) => native.transformJsx(source, 'placed.tsx', true, null, null, null, templates).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const PARTS = `
const T = createContext('light')
const Theme = (p) => { provide(T, p.v); return <>{p.children}</> }
const Read = () => <i>{useContext(T)}</i>
const read = () => useContext(T)
const Wait = async (p) => { await sleep(p.ms); return <section>{p.children}</section> }
const Deep = async (p) => {
  await sleep(p.ms)
  const el = <p>{read()}</p>
  const icon = <Read />
  return <Theme v={useContext(T) + '!'}><h1>{icon} title</h1>{el}</Theme>
}
`

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

function build(compile: Compile, body: string, templates: boolean): App {
  const code = compile(`${PARTS}const App = (p) => { const v = p.v, ms = p.ms; ${body} }`, templates)
  const js = transformSync(code.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const scope = { ...core, ...server, sleep }

  return new Function(...Object.keys(scope), `${js}\nreturn App`)(...Object.values(scope)) as App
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

/** Without comments and the swap script, so an expectation shows only the page. */
const clean = (html: string): string => html.replace(/<!--[^>]*-->|<script[^]*?<\/script>|<style[^]*?<\/style>/g, '')

const late = (content: string, shell: string): string =>
  `${shell}<template id="pyreon-s-0"></template>wait<template id="pyreon-t-0">${content}</template>`

/** Name, body of `App`, the page for a provider that says `?`, and with string templates if that is another one. */
const PAGES: [string, string, string, string?][] = [
  ['the only child', 'return <Theme v={v}><p>{read()}</p></Theme>', '<p>?</p>'],
  [
    'the only child of each component, in a late boundary',
    'return <Theme v={v}><Suspense fallback="wait"><Wait ms={ms}><p>{read()}</p></Wait></Suspense></Theme>',
    late('<section><p>?</p></section>', ''),
  ],
  ['one of two children', 'return <Theme v={v}><p>{read()}</p><b>x</b></Theme>', '<p>?</p><b>x</b>', '<p>light</p><b>x</b>'],
  ['a const', 'const el = <p>{read()}</p>; return <Theme v={v}>{el}<b>x</b></Theme>', '<p>?</p><b>x</b>', '<p>light</p><b>x</b>'],
  [
    'content of a late boundary',
    'return <Theme v={v}><h1>{read()}</h1><Suspense fallback="wait"><Wait ms={ms}><p>{read()}</p><b>x</b></Wait></Suspense></Theme>',
    late('<section><p>?</p><b>x</b></section>', '<h1>?</h1>'),
    late('<section><p>light</p><b>x</b></section>', '<h1>light</h1>'),
  ],
  [
    'a const of the page in a late boundary',
    'const el = <p title={read()}>{read()}</p>; return <Theme v={v}><h1>a</h1><Suspense fallback="wait"><Wait ms={ms}>{el}</Wait></Suspense></Theme>',
    late('<section><p title="?">?</p></section>', '<h1>a</h1>'),
    late('<section><p title="light">light</p></section>', '<h1>a</h1>'),
  ],
  [
    'a component const, in the shell and in a late boundary',
    'const icon = <Read />; return <Theme v={v}><h1>{icon} title</h1><Suspense fallback="wait"><Wait ms={ms}><p>{icon}</p><b>x</b></Wait></Suspense></Theme>',
    late('<section><p><i>?</i></p><b>x</b></section>', '<h1><i>?</i> title</h1>'),
    late('<section><p><i>light</i></p><b>x</b></section>', '<h1><i>light</i> title</h1>'),
  ],
  [
    'consts and a provider made inside a late boundary',
    'return <Theme v={v}><h1>a</h1><Suspense fallback="wait"><Deep ms={ms} /></Suspense></Theme>',
    late('<h1><i>?!</i> title</h1><p>?!</p>', '<h1>a</h1>'),
    late('<h1><i>?</i> title</h1><p>?</p>', '<h1>a</h1>'),
  ],
]

describe.each(backends)('%s: where an element reads its context', (_name, compile) => {
  it.each(PAGES)('streams it for three requests at once: %s', async (_what, body, page, withTemplates) => {
    const requests: [string, number][] = [
      ['A', 12],
      ['B', 2],
      ['C', 6],
    ]
    const stream = (app: App): Promise<string[]> =>
      Promise.all(
        requests.map(([v, ms]) =>
          server.runWithRequestContext(() => readAll(server.renderToStream(core.h(app, { v, ms }))), {}),
        ),
      )
    const expected = (text: string): string[] => requests.map(([v]) => text.replaceAll('?', v))
    const plain = await stream(build(compile, body, false))
    const templates = await stream(build(compile, body, true))
    expect(plain.map(clean)).toEqual(expected(page))
    expect(templates.map(clean)).toEqual(expected(withTemplates ?? page))
    if (!withTemplates) expect(templates).toEqual(plain)
  })
})
