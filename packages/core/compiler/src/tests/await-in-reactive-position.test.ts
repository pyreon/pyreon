/**
 * An `await` (or `yield`) in JSX is a VALUE, evaluated once (#5006).
 *
 * The expression runs where the async (or generator) function body runs: it
 * cannot be re-evaluated lazily, and a non-async arrow cannot hold it. The
 * compiler wrapped it like any other dynamic expression, so
 * `<List items={await load()} />` in an async component became
 * `_rp(() => await load())`, which does not parse. The rule now lives in
 * `isDynamic` (never reactive), the template / text-fusion / SSR-template paths
 * (they bail to h(), whose JSX evaluates in the body), and the `<Defer>` inline
 * rewrite (it would move the child into a render-prop arrow). An `await` inside
 * a NESTED function belongs to that function and changes nothing.
 *
 * Each case runs through both backends (Rust when the addon is built) and
 * every compilation mode; the runtime proof is runtime-dom's
 * `compiled-await-in-prop.test.tsx`.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { transformDeferInline } from '../defer-inline'
import { transformJSX_JS } from '../jsx'

type NativeTransform = (
  ...args: [
    code: string,
    filename: string,
    ssr: boolean,
    known: string[] | null,
    reactivityLens?: boolean,
    collapse?: unknown,
    ssrTemplate?: boolean,
    templatizeComponentChildren?: boolean,
  ]
) => { code: string }

let nativeTransform: NativeTransform | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativeTransform = (
    createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as {
      transformJsx: NativeTransform
    }
  ).transformJsx
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

type Mode = { ssr?: boolean; ssrTemplate?: boolean; templatizeComponentChildren?: boolean }

const MODES: [string, Mode][] = [
  ['client', {}],
  ['ssr', { ssr: true }],
  ['ssrTemplate', { ssr: true, ssrTemplate: true }],
  ['templatizeComponentChildren', { templatizeComponentChildren: true }],
]

const backends: [string, (src: string, m: Mode) => string][] = [
  ['JavaScript', (src, m) => transformJSX_JS(src, 'a.tsx', m).code],
]

if (nativeTransform) {
  const nt = nativeTransform
  backends.push([
    'Rust',
    (src, m) =>
      nt(src, 'a.tsx', m.ssr === true, null, false, undefined, m.ssrTemplate === true, m.templatizeComponentChildren === true)
        .code,
  ])
}

/** Compile through every backend; assert valid output; return the client emit per backend. */
function compileAll(src: string, mode: Mode = {}): string[] {
  return backends.map(([name, run]) => {
    const out = run(src, mode)
    expect(parseSync('a.tsx', out).errors, `${name}\n${out}`).toEqual([])
    return out
  })
}

const body = (out: string) =>
  out
    .split('\n')
    .filter((l) => !l.startsWith('import '))
    .join('\n')
    .trim()

describe('an awaited expression is a value, not a reactive wrapper (#5006)', () => {
  test('the issue repro: a component prop in an async component', () => {
    const src = `const Async = async () => <List items={await load()} />`
    for (const out of compileAll(src)) {
      expect(body(out)).toBe(`const Async = async () => <List items={await load()} />`)
    }
  })

  test('every mode emits valid code for every reactive position', () => {
    const src = [
      `import { signal } from '@pyreon/reactivity'`,
      `const s = signal(0)`,
      `const A = async (props) => (`,
      `  <section title={await t()} class={{ on: s(), x: await c() }}>`,
      `    <List a={await f(1)} b={props.x} c={s() ? await f(2) : 0} {...(await rest())} />`,
      `    <Show when={await ok()}><b>{await label()}</b></Show>`,
      `    <p>n {s()} of {await total()}</p>`,
      '    <i>{`v${await v()}`}</i>',
      `  </section>`,
      `)`,
    ].join('\n')
    for (const [, mode] of MODES) {
      const outs = compileAll(src, mode)
      for (const out of outs) {
        // No accessor the compiler builds holds an `await` of the body.
        expect(out).not.toMatch(/=>\s*\(?\s*await\b/)
        expect(out).not.toMatch(/_rp\(\(\) => [^)]*await/)
        // Every await survives exactly once.
        expect(out.match(/\bawait\b/g)?.length).toBe(src.match(/\bawait\b/g)?.length)
      }
      if (outs.length === 2) expect(outs[1]).toBe(outs[0])
    }
  })

  test('sibling props keep their wrapping; the awaited ones are evaluated in source order', () => {
    const src = `const A = async (props) => <List a={await f(1)} b={props.x} c={await f(2)}>{await g()}</List>`
    for (const out of compileAll(src)) {
      expect(body(out)).toBe(
        `const A = async (props) => <List a={await f(1)} b={_pp(props, "x")} c={await f(2)}>{await g()}</List>`,
      )
    }
  })

  test('a ternary beside a signal read is read once (the whole expression is a value)', () => {
    const src = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\nconst A = async () => <List items={s() ? await load() : 1} />`
    for (const out of compileAll(src)) expect(out).toContain(`items={s() ? await load() : 1}`)
  })

  test('a DOM element holding an await keeps the h() path; a templatable sibling subtree still templates', () => {
    const src = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\nconst A = async () => <div><span>{await load()}</span><p>{s()}</p></div>`
    for (const out of compileAll(src)) {
      expect(out).toContain(`<div><span>{await load()}</span>{_tpl("<p> </p>"`)
    }
  })

  test('a template root key is evaluated at the call site and keeps the template', () => {
    for (const out of compileAll(`const A = async () => <li key={await k()}>x</li>`)) {
      expect(body(out)).toBe(`const A = async () => _tpl("<li>x</li>", () => null, 1, await k())`)
    }
  })

  test('a nested element key with an await keeps the h() path instead of being dropped', () => {
    for (const out of compileAll(`const A = async () => <ul><li key={await k()}>x</li></ul>`)) {
      expect(out).toContain('await k()')
    }
  })

  test('text fusion leaves an awaited part as its own child', () => {
    const src = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\nconst A = async () => <p>a {s()} b {await load()}</p>`
    for (const out of compileAll(src)) {
      expect(out).not.toContain('_fuse(')
      expect(out).toContain('{await load()}')
    }
  })

  test('module top-level await in JSX', () => {
    for (const out of compileAll(`const el = <div title={await load()}>{await load()}</div>`)) {
      expect(body(out)).toBe(`const el = <div title={await load()}>{await load()}</div>`)
    }
  })

  test('yield in a generator follows the same rule', () => {
    for (const out of compileAll(`function* G(props) { yield <List items={yield props.x} /> }`)) {
      expect(body(out)).toBe(`function* G(props) { yield <List items={yield props.x} /> }`)
    }
  })
})

describe('an await inside a nested function belongs to that function', () => {
  test('an async handler is untouched and its element still templates', () => {
    const src = `const A = async (props) => <button onClick={async () => { await save(props.id) }}>{props.label}</button>`
    for (const out of compileAll(src)) {
      expect(out).toContain('_tpl("<button> </button>"')
      expect(out).toContain('__root.__ev_click = async () => { await save(props.id) }')
    }
  })

  test('an async IIFE prop keeps its reactive wrapper', () => {
    const src = `const A = async () => <List items={(async () => await load())()} />`
    for (const out of compileAll(src)) {
      expect(body(out)).toBe(`const A = async () => <List items={_rp(() => (async () => await load())())} />`)
    }
  })
})

describe('<Defer> inline form does not move an awaited child into its render prop', () => {
  test('bails with a named warning and leaves the source unchanged', () => {
    const src = [
      `import { Defer } from '@pyreon/core'`,
      `import { Modal } from './Modal'`,
      `const A = async () => <Defer when={open()}><Modal title={await t()} /></Defer>`,
    ].join('\n')
    const r = transformDeferInline(src, 'a.tsx')
    expect(r.changed).toBe(false)
    expect(r.code).toBe(src)
    expect(r.warnings.map((w) => w.code)).toEqual(['defer-inline/suspending-child'])
  })

  test('an await inside a nested function of the child is still rewritten', () => {
    const src = [
      `import { Defer } from '@pyreon/core'`,
      `import { Modal } from './Modal'`,
      `const A = () => <Defer when={open()}><Modal onSave={async () => { await save() }} /></Defer>`,
    ].join('\n')
    const r = transformDeferInline(src, 'a.tsx')
    expect(r.changed).toBe(true)
    expect(r.warnings).toEqual([])
  })
})
