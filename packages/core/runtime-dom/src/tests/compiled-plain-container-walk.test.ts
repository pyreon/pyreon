/**
 * Mounted proof that a Plain Mode read in a container the pre-pass used to
 * skip yields the VALUE, through both backends' full pipelines (pre-pass, then
 * JSX transform): a destructured props default stays reactive, and an
 * \`accessor\` field and a static block read the current value. The reads sit
 * outside JSX on purpose: inside JSX the JSX pass auto-calls a bare signal and
 * would hide the gap.
 *
 * Before the fix both pre-passes left those reads bare, so the default and
 * the field held the signal FUNCTION (`'n' + count` rendered its source text).
 * Output parity is locked by the compiler's `plain-container-walk.test.ts`;
 * this proves the values.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS, transformPlain } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import * as template from '../template'

type Backend = (source: string) => string

const backends: [string, Backend][] = [
  [
    'JavaScript',
    (source) => {
      const plained = transformPlain(source, 'plain.tsx')
      if (!plained) throw new Error('[harness] not a Plain Mode module')
      return transformJSX_JS(plained.code, 'plain.tsx').code
    },
  ],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
    transformPlain: (source: string, filename: string, known: null) => { code: string } | null
  }
  backends.push([
    'Rust',
    (source) => {
      const plained = native.transformPlain(source, 'plain.tsx', null)
      if (!plained) throw new Error('[harness] the native pre-pass did not take the module')
      return native.transformJsx(plained.code, 'plain.tsx', false, null).code
    },
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const MODULES: Record<string, Record<string, unknown>> = {
  '@pyreon/core': core,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': { ...template, ...dom },
}

const SOURCE = `'use plain'
import { derived, state } from '@pyreon/core/plain'

let count = state(0)
export const setCount = (n) => {
  count = n
}

export function Card({ label = 'n' + count }) {
  const text = () => label
  return <i>{text()}</i>
}

export class Holder {
  static first
  static {
    Holder.first = 'w' + count
  }
  accessor label = 'v' + count
}

let cart = state({ items: [{ price: 1 }], rate: 2, get sum() { return this.items.reduce((all, item) => all + item.price, 0) }, get total() { return this.sum * this.rate } })
export const buy = (price) => {
  cart.items.push({ price })
}
export const setRate = (rate) => {
  cart.rate = rate
}

export function Total() {
  const twice = derived(cart.total * 2)
  return <b title={cart.total}>{cart.total} {twice}</b>
}
`

type Loaded = {
  buy: (price: number) => void
  setRate: (rate: number) => void
  Total: () => unknown
  setCount: (n: number) => void
  Card: (props: Record<string, unknown>) => unknown
  Holder: (new () => { label: string }) & { first: string }
}

/** Compile, resolve the emitted imports from the real packages, evaluate. */
function load(compile: Backend): Loaded {
  const out = compile(SOURCE)
  const bindings: Record<string, unknown> = { h: core.h, Fragment: core.Fragment }
  for (const m of out.matchAll(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?$/gm)) {
    const mod = MODULES[m[2]!]
    if (!mod) throw new Error(`[harness] unexpected import from ${m[2]}`)
    for (const raw of m[1]!.split(',')) {
      const [imported, local] = raw.trim().split(/\s+as\s+/)
      if (!imported) continue
      if (!(imported in mod)) throw new Error(`[harness] ${m[2]} has no export ${imported}`)
      bindings[(local ?? imported).trim()] = mod[imported]
    }
  }
  const code = transformSync(out.replace(/^import\s.*$/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    target: 'es2022',
  }).code
  const names = Object.keys(bindings)

  return new Function(...names, `${code}\nreturn { setCount, Card, Holder, buy, setRate, Total }`)(...Object.values(bindings)) as Loaded
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a Plain Mode read in a skipped container yields the value', () => {
  it('both backends are exercised wherever the job builds the binary', () => {
    // This package types `process.env` as `{ NODE_ENV }` only.
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    if (env?.PYREON_REQUIRE_NATIVE_COMPILER) expect(backends.map(([n]) => n)).toEqual(['JavaScript', 'Rust'])
  })

  for (const [name, compile] of backends) {
    describe(name, () => {
      it('a destructured props default renders the value and stays reactive', () => {
        const m = load(compile)
        const host = document.createElement('div')
        document.body.appendChild(host)
        dom.mountChild(core.h(m.Card as never, {}), host)
        expect(host.innerHTML).toBe('<i>n0</i>')
        m.setCount(2)
        expect(host.innerHTML).toBe('<i>n2</i>')
      })

      it('an accessor field and a static block read the current value', () => {
        const m = load(compile)
        expect(m.Holder.first).toBe('w0')
        expect(new m.Holder().label).toBe('v0')
        m.setCount(5)
        expect(new m.Holder().label).toBe('v5')
      })

      it('a getter in the state follows what it reads, another getter too', () => {
        const m = load(compile)
        const host = document.createElement('div')
        document.body.appendChild(host)
        dom.mountChild(core.h(m.Total as never, {}), host)
        const shown = () => [host.querySelector('b')!.title, host.textContent]
        expect(shown()).toEqual(['2', '2 4'])
        m.buy(4)
        expect(shown()).toEqual(['10', '10 20'])
        m.setRate(3)
        expect(shown()).toEqual(['15', '15 30'])
      })
    })
  }
})
