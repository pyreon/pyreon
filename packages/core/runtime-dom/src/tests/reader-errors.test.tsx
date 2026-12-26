/**
 * An error in a part of the page belongs to that part, not to the code that wrote the
 * signal: `n.set(1)` returns, the error handler is told once, every other part updates,
 * and the part that failed shows the next value. Real source through each compiler
 * backend and through `h()`, mounted and hydrated, written alone and in a `batch()`.
 *
 * And who hears it without a handler: `reportError` where there is one, else the console.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { batch, setErrorHandler, signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'

type Compile = (source: string, ssr: boolean) => string

const backends: [string, Compile][] = [
  ['h()', (source) => source],
  ['JavaScript', (source, ssr) => transformJSX_JS(source, 'a.tsx', { ssr }).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source, ssr) => native.transformJsx(source, 'a.tsx', ssr, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const RUNTIME = { ...server, ...reactivity, ...core, ...dom }

function evalApp(code: string, scope: object): core.ComponentFn {
  const body = transformSync(code.replace(/^import[^\n]*\n/gm, ''), { loader: 'jsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
  const all = { ...RUNTIME, ...scope }

  return new Function(...Object.keys(all), `${body}\nreturn App`)(...Object.values(all)) as core.ComponentFn
}

let told: string[] = []
const open: (() => void)[] = []

beforeEach(() => {
  told = []
  setErrorHandler((err) => told.push((err as Error).message))
})

afterEach(() => {
  for (const close of open.splice(0)) close()
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** `read` throws for 1. The parts before and after show whether the others are updated. */
const PARTS: [what: string, part: string, after0: string, after2: string][] = [
  ['a text', '<p>{() => read(n())}</p>', '<p>0</p>', '<p>2</p>'],
  ['an attribute', '<p title={() => `t${read(n())}`}>x</p>', '<p title="t0">x</p>', '<p title="t2">x</p>'],
  ['a class', '<p class={() => `c${read(n())}`}>x</p>', '<p class="c0">x</p>', '<p class="c2">x</p>'],
  ['a condition', '<p>{() => read(n()) > 1 ? <u>big</u> : <u>small</u>}</p>', '<p><u>small</u></p>', '<p><u>big</u></p>'],
  ['a <Show>', '<p><Show when={() => read(n()) > 1} fallback={<i>small</i>}><u>big</u></Show></p>', '<p><i>small</i></p>', '<p><u>big</u></p>'],
  ['a <For>', '<p><For each={() => [read(n())]} by={(x) => x}>{(x) => <u>{x}</u>}</For></p>', '<p><u>0</u></p>', '<p><u>2</u></p>'],
  ['a prop', '<p><Row v={() => read(n())} /></p>', '<p><u>0</u></p>', '<p><u>2</u></p>'],
  ['a computed', '<p>{() => half()}</p>', '<p>0</p>', '<p>2</p>'],
]

const page = (host: HTMLElement): string => host.innerHTML.replace(/<!--.*?-->/g, '')

async function start(compile: Compile, part: string, how: 'mount' | 'hydrate') {
  const n = signal(0)
  const read = (v: number): number => {
    if (v === 1) throw new Error('part')

    return v
  }
  const source = `
const half = computed(() => read(n()))
const Row = (p) => <u>{() => p.v()}</u>
const Other = () => <b>{() => n()}</b>
const App = () => <div><Other />${part}<Other /></div>`
  const host = document.createElement('div')
  const app = core.h(evalApp(compile(source, false), { n, read }), null)
  if (how === 'hydrate') {
    host.innerHTML = await server.renderToString(core.h(evalApp(compile(source, true), { n, read }), null))
    open.push(dom.hydrateRoot(host, app))
  } else open.push(dom.mount(app, host))

  return { n, host }
}

describe.each(backends)('%s', (_name, compile) => {
  describe.each(['mount', 'hydrate'] as const)('%s', (how) => {
    it.each(PARTS)('%s that throws: told once, the others update, and it shows the next value', async (_what, part, after0, after2) => {
      const writes: [string, (write: () => void) => void][] = [
        ['alone', (write) => write()],
        ['batch', (write) => batch(write)],
      ]
      for (const [, run] of writes) {
        const { n, host } = await start(compile, part, how)
        expect(page(host)).toBe(`<div><b>0</b>${after0}<b>0</b></div>`)
        told = []
        run(() => n.set(1))
        expect(told).toEqual(['part'])
        expect(page(host)).toBe(`<div><b>1</b>${after0}<b>1</b></div>`)
        run(() => n.set(2))
        expect(told).toEqual(['part'])
        expect(page(host)).toBe(`<div><b>2</b>${after2}<b>2</b></div>`)
      }
    })
  })
})

describe('an error that no handler takes', () => {
  const error = new Error('unhandled')
  let printed: unknown[][]

  /** A page with a text that throws once `s` is 1, and no handler of the app. */
  function update(): void {
    const s = signal(0)
    const text = (): string => {
      if (s() === 1) throw error

      return 'fine'
    }
    const host = document.createElement('div')
    open.push(dom.mount(core.h('p', null, text), host))
    s.set(1)
  }

  beforeEach(() => {
    setErrorHandler(undefined as never)
    printed = []
    vi.spyOn(console, 'error').mockImplementation((...args) => void printed.push(args))
  })

  it.each(['development', 'production'])('is given to reportError, once, and not printed as well (%s)', (mode) => {
    vi.stubEnv('NODE_ENV', mode)
    const reported: unknown[] = []
    vi.stubGlobal('reportError', (err: unknown) => reported.push(err))
    update()
    expect(reported).toEqual([error])
    expect(printed).toEqual([])
  })

  it.each(['development', 'production'])('is printed where there is no reportError (%s)', (mode) => {
    vi.stubEnv('NODE_ENV', mode)
    vi.stubGlobal('reportError', undefined)
    update()
    expect(printed).toEqual([['[pyreon] Unhandled effect error:', error]])
  })

  it('is not given to reportError when the app has a handler', () => {
    const reported: unknown[] = []
    vi.stubGlobal('reportError', (err: unknown) => reported.push(err))
    setErrorHandler((err) => told.push((err as Error).message))
    update()
    expect([told, reported, printed]).toEqual([['unhandled'], [], []])
  })
})
