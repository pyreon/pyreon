/**
 * Mounted proof that JSX inside containers the Rust walk used to skip is
 * lowered and stays reactive, through both compiler backends: a destructured
 * prop default, a TS namespace body, an `accessor` field and a decorator
 * argument.
 *
 * Before the fix the Rust backend left that JSX raw. The downstream JSX step
 * then built it with plain `h()`, reading `count()` once, so the text never
 * updated. The JS backend lowered it. Output parity is locked by the
 * compiler's `container-walk-parity.test.ts`; this proves the DOM.
 *
 * Real source goes through `transformJSX_JS` and the Rust addon (when built);
 * vitest's own JSX transform never emits `_tpl`.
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

const backends: [string, Backend][] = [['JavaScript', (source) => transformJSX_JS(source, 'containers.tsx').code]]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['Rust', (source) => native.transformJsx(source, 'containers.tsx', false, null).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const MODULES: Record<string, Record<string, unknown>> = {
  '@pyreon/core': core,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': { ...template, ...dom },
}

const SOURCE = `
import { signal } from '@pyreon/reactivity'

export const count = signal(0)

export const Card = ({ icon = <b>{count()}</b> }) => <section>{icon}</section>

export namespace Views {
  export const Label = () => <i>{count()}</i>
}

export class Holder {
  accessor el = <u>{count()}</u>
}

export const decorated = []
const keep = (v) => (_target, _context) => {
  decorated.push(v)
}
@keep(<s>{count()}</s>)
class Decorated {}
`

type Loaded = {
  count: reactivity.Signal<number>
  Card: (props: Record<string, unknown>) => unknown
  Views: { Label: () => unknown }
  Holder: new () => { el: unknown }
  decorated: unknown[]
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
  // The downstream JSX step, as the Vite pipeline runs it: whatever the
  // compiler left as JSX is built with `h()`. Namespaces, `accessor` and the
  // decorator are lowered for the runtime.
  const code = transformSync(out.replace(/^import\s.*$/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    target: 'es2022',
  }).code
  const names = Object.keys(bindings)

  return new Function(...names, `${code}\nreturn { count, Card, Views, Holder, decorated }`)(
    ...Object.values(bindings),
  ) as Loaded
}

function mount(node: unknown): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  dom.mountChild(node as never, host)

  return host
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('JSX in a skipped container renders and stays reactive', () => {
  it('both backends are exercised wherever the job builds the binary', () => {
    // This package types `process.env` as `{ NODE_ENV }` only.
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    if (env?.PYREON_REQUIRE_NATIVE_COMPILER) expect(backends.map(([n]) => n)).toEqual(['JavaScript', 'Rust'])
  })

  for (const [name, compile] of backends) {
    describe(name, () => {
      it('a destructured prop default', () => {
        const m = load(compile)
        const host = mount(core.h(m.Card as never, {}))
        expect(host.innerHTML).toBe('<section><b>0</b></section>')
        m.count.set(1)
        expect(host.innerHTML).toBe('<section><b>1</b></section>')
      })

      it('a TS namespace body', () => {
        const m = load(compile)
        const host = mount(core.h(m.Views.Label as never, {}))
        expect(host.innerHTML).toBe('<i>0</i>')
        m.count.set(2)
        expect(host.innerHTML).toBe('<i>2</i>')
      })

      it('an accessor field', () => {
        const m = load(compile)
        const host = mount(new m.Holder().el)
        expect(host.innerHTML).toBe('<u>0</u>')
        m.count.set(3)
        expect(host.innerHTML).toBe('<u>3</u>')
      })

      it('a decorator argument', () => {
        const m = load(compile)
        expect(m.decorated).toHaveLength(1)
        const host = mount(m.decorated[0])
        expect(host.innerHTML).toBe('<s>0</s>')
        m.count.set(4)
        expect(host.innerHTML).toBe('<s>4</s>')
      })
    })
  }
})
