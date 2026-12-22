/**
 * A Plain Mode props default with JSX in it, run through the REAL pipeline:
 * the plain pre-pass, the JSX transform, then a mount with this package. The
 * compiler's own `plain-props-kept.test.ts` executes its output with a small
 * stand-in `h`, which cannot show two things that decide whether a closure in
 * JSX runs while the props pattern is evaluated:
 *
 * - a compiled DOM template runs its bindings when it is BUILT, so a closure in
 *   a DOM element's attribute, child or `ref` runs as the default is
 *   evaluated, and a read of a later key there throws in plain JS;
 * - a component element only stores its attribute values in props (the
 *   component runs at mount), so a closure there runs later.
 *
 * Each case mounts the source as written (the reference: destructuring
 * evaluated by JS) and the Plain Mode output, and requires the same result,
 * thrown error included. On main the DOM cases rendered a value where the
 * reference throws, because the default was pasted at the read site.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS, transformPlain } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import * as template from '../template'

type Plain = (source: string) => { code: string; warnings: string[] }
type Jsx = (source: string) => string

const backends: [string, Plain, Jsx][] = [
  [
    'JavaScript',
    (source) => {
      const r = transformPlain(source, 'plain.tsx')
      if (!r) throw new Error('[harness] not a Plain Mode module')
      return { code: r.code, warnings: r.warnings.map((w) => w.message) }
    },
    (source) => transformJSX_JS(source, 'plain.tsx').code,
  ],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, known: null) => { code: string }
    transformPlain: (source: string, filename: string, known: null) => { code: string; warnings: Array<{ message: string }> } | null
  }
  backends.push([
    'Rust',
    (source) => {
      const r = native.transformPlain(source, 'plain.tsx', null)
      if (!r) throw new Error('[harness] the native pre-pass did not take the module')
      return { code: r.code, warnings: r.warnings.map((w) => w.message) }
    },
    (source) => native.transformJsx(source, 'plain.tsx', false, null).code,
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const MODULES: Record<string, Record<string, unknown>> = {
  '@pyreon/core': core,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': { ...template, ...dom },
}

/** Resolve the emitted imports from the real packages, evaluate, mount `C`; the HTML, or the error it threw. */
function mount(compiled: string): string {
  const bindings: Record<string, unknown> = { h: core.h, Fragment: core.Fragment }
  for (const m of compiled.matchAll(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?$/gm)) {
    const mod = MODULES[m[2]!]
    if (!mod) throw new Error(`[harness] unexpected import from ${m[2]}`)
    for (const raw of m[1]!.split(',')) {
      const [imported, local] = raw.trim().split(/\s+as\s+/)
      if (!imported) continue
      if (!(imported in mod)) throw new Error(`[harness] ${m[2]} has no export ${imported}`)
      bindings[(local ?? imported).trim()] = mod[imported]
    }
  }
  const code = transformSync(compiled.replace(/^import\s.*$/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    target: 'es2022',
  }).code
  const C = new Function(...Object.keys(bindings), `${code}\nreturn C`)(...Object.values(bindings))
  const host = document.createElement('div')
  document.body.appendChild(host)
  try {
    dom.mountChild(core.h(C, {}), host)
  } catch (e) {
    return `threw: ${(e as Error).message}`
  }
  // A component that throws during setup renders the dev error box (`[C] <message>`) instead.
  if (host.innerHTML.includes('<pre')) return `threw: ${/\[C\] ([^\n<]*)/.exec(host.innerHTML)?.[1] ?? host.innerHTML}`

  // Marker comments differ between a live read and a one-time value; the rendered content does not.
  return host.innerHTML.replace(/<!--[^>]*-->/g, '')
}

/** `X` renders what its `r` prop gives; `NS.X` is the same component behind a member tag. */
const module = (plain: boolean, a: string): string =>
  `${plain ? "'use plain'\n" : ''}function X(p) { return <i>{typeof p.r === 'function' ? p.r() : 'n'}</i> }
const NS = { X }
export function C({ a = ${a}, b = 'B' }) { return <div>{a}</div> }
`

const TDZ = /^threw: Cannot access 'b' before initialization/

// [label, the default, kept (pattern kept with the warning), throws in JS]
const CASES: Array<[string, string, boolean, boolean]> = [
  ['a closure in a component attribute', '<X r={() => b} />', false, false],
  ['a closure in a member-tag component attribute', '<NS.X r={() => b} />', false, false],
  ['a closure as a component child', '<X>{() => b}</X>', true, false],
  ['a closure in a component spread', '<X {...{ r: () => b }} />', true, false],
  ['a closure in a DOM attribute', '<u title={() => b}>x</u>', true, true],
  ['a closure as a DOM child', '<u>{() => b}</u>', true, true],
  ['a DOM ref', "<u ref={(el) => el.setAttribute('t', b)}>x</u>", true, true],
  ['a DOM event handler (accepted imprecision: it runs later)', '<u onClick={() => b}>x</u>', true, false],
  ['a DOM element passed as a component prop', '<X r={<u title={() => b}>x</u>} />', true, true],
  ['a component inside a DOM element', '<u><X r={() => b} /></u>', true, false],
]

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a props default with JSX, through the real pipeline, computes what JS does', () => {
  it('both backends are exercised wherever the job builds the binary', () => {
    // This package types `process.env` as `{ NODE_ENV }` only.
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    if (env?.PYREON_REQUIRE_NATIVE_COMPILER) expect(backends.map(([n]) => n)).toEqual(['JavaScript', 'Rust'])
  })

  for (const [name, plain, jsx] of backends) {
    describe(name, () => {
      for (const [label, a, kept, throws] of CASES) {
        it(`${label}: ${kept ? 'kept' : 'stays live'}${throws ? ', throws as JS does' : ''}`, () => {
          const reference = mount(jsx(module(false, a)))
          if (throws) expect(reference).toMatch(TDZ)
          else expect(reference).not.toMatch(/^threw/)
          const out = plain(module(true, a))
          expect(mount(jsx(out.code))).toBe(reference)
          expect(out.warnings.some((w) => w.includes('`b` is read before it is initialized'))).toBe(kept)
          if (!kept) expect(out.code).toContain(`(props.a ?? (${a.replace('b}', "(props.b ?? ('B'))}")}))`)
        })
      }
    })
  }
})
