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

/**
 * The class, not a list of the emits that wrap: every place of an element or a
 * component where an expression can stand (`E`), every shape that holds the
 * `await` or `yield` of the component (`W`), and what stands beside it (`N`),
 * because a neighbour decides the emit: one live spread moves ALL spreads of
 * its element into accessors, and out of the order of the JSX.
 */
const SHAPES = [
  '(W f(1))',
  's() + (W f(1))',
  's() ? W f(1) : <i>{s()}</i>',
  '{ a: W f(1), get b() { return s() } }',
  '<i {...(W f(1))} {...make()}>{s()}</i>',
  '<C v={W f(1)}>{s()}</C>',
  'g(async () => s(), <i>{s()}</i>, W f(1))',
]

const PLACES = [
  '<b title={E}N>{s()}</b>',
  '<b class={E}N />',
  '<b style={E}N />',
  '<b ref={E} onClick={W f(2)}N />',
  '<b key={E}N>t</b>',
  '<input value={E}N />',
  '<b {...(E)}N>{s()}</b>',
  '<bN {...(E)} />',
  '<b a={W f(2)}N {...(E)} title={W f(3)}>{W f(4)}</b>',
  '<div><b {...{ t: (E), u: s() }}N>t</b></div>',
  '<select {...(E)}N><option value="a">{s()}</option></select>',
  '<bN>{E}</b>',
  '<bN>a {E} {s()}</b>',
  '<bN><i>{E}</i></b>',
  '<C v={E}N>{s()}</C>',
  '<C {...(E)}N />',
  '<C key={E}N>t</C>',
  '<CN>{E}</C>',
  '<CN><b title={E}>{s()}</b></C>',
  '<C r={<b {...(E)} {...make()} />}N />',
  '<><b>{E}</b>{s()}</>',
  '<For each={E} by={(r) => r.id}>{(r) => <b>{r.t}{s()}</b>}</For>',
  '<Show when={E} fallback={<i>{s()}</i>}>t</Show>',
  '<Show when={s()} fallback={E}>{s()}</Show>',
]

const BESIDE = ['', ' title={s()}', ' {...p}', ' {...make()}', ' {...{ get z() { return s() } }}', ' {...make()} {...p.q()}']

/** Does a `_liveSpread` element hold an `await` or `yield` of the component? Its spreads are read after it. */
function readsLate(out: string): boolean {
  const holds = (node: unknown, isLate: boolean): boolean => {
    if (Array.isArray(node)) return node.some((item) => holds(item, isLate))
    if (!node || typeof node !== 'object') return false
    const n = node as Record<string, unknown> & { type?: string; callee?: { name?: string } }
    if (isLate && (n.type === 'AwaitExpression' || n.type === 'YieldExpression')) return true
    if (n.type?.endsWith('FunctionExpression')) return holds(n.body, false)
    const inside = isLate || (n.type === 'CallExpression' && n.callee?.name === '_liveSpread')

    return Object.values(n).some((child) => holds(child, inside))
  }

  return holds(parseSync('a.tsx', out).program.body, false)
}

describe('every place an expression can stand in', { timeout: 60_000 }, () => {
  test.each([
    ['await', 'async (p) => ', ''],
    ['yield', 'function* (p) { return ', ' }'],
  ])('%s is evaluated once, in source order, outside of every accessor', (word, head, tail) => {
    const order = (text: string) => text.match(/\b(?:await|yield) f\(\d\)/g)?.join()
    const elements = PLACES.flatMap((place) =>
      BESIDE.filter((beside) => !beside || place.includes('N')).flatMap((beside) =>
        SHAPES.map((shape) => place.replace('N', beside).replace('E', shape).replaceAll('W ', `${word} `)),
      ),
    )
    const wrong: string[] = []

    for (const jsx of elements) {
      const src = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\nconst A = ${head}${jsx}${tail}\n`
      expect(parseSync('a.tsx', src).errors, src).toEqual([])

      for (const [label, mode] of MODES) {
        const outs = backends.map(([, run]) => run(src, mode))
        // A `yield` or an `await` in an arrow of the compiler's does not parse.
        const fine = outs.every(
          (out) =>
            out === outs[0] &&
            parseSync('a.tsx', out).errors.length === 0 &&
            order(out) === order(src) &&
            !readsLate(out),
        )
        if (!fine) wrong.push(`${label}: ${jsx}\n${outs.join('\n')}`)
      }
    }

    expect(wrong.length, wrong.slice(0, 3).join('\n\n')).toBe(0)
    expect(elements.length).toBeGreaterThan(800)
  })

  // Elements the generated sources of `fuzz-equivalence.test.ts` came up with, as
  // they were: the awaited spread before, between and after a call, beside JSX in
  // a spread, a name written twice, a `key`, a handler.
  test.each([
    'const A = async () => <p class="c9" data-x={`v${s() + -19}`} {...(await aw(5))} style="color: red" {...make(<b>{ext.x()}</b>)}>{[1, 2].map((s) => <li>{s()}</li>)}</p>',
    'const A = async () => <p><span onClick={() => { [s] = ext }} {...{ [s ? "a" : "b"]: () => s.set, s }} {...(await aw(5))}><img title={("7" + "t") as string} class="c9" {...{ s }} /></span></p>',
    'const A = async () => <button {...{ s }} {...(await aw(5))}>text7<li key={await aw(19)}>k</li></button>',
    'const A = async () => <main class={s()} class="c5"><input title="t2" {...{ ...rest, ...make() }} {...rest.a} onClick={() => ext.go()} class="k" id={`v${470}`} class="c8" {...(await aw(5))} /></main>',
    'const A = async () => <br title="t2" {...(ext.on ? make() : null)} {...{ icon: <i title={ext.t()} />, title: ext.t() }} {...(await aw(5))} />',
    'const A = async () => <ul>{row.done() && <li id="t12" {...rest}><main data-x={s()} id={`x`} {...{ s, render: () => [s, 1] }} {...(await aw(5))}><p>a {s} b {await aw(16)}</p></main></li>}</ul>',
    'const A = async () => <p>{s() ? <li data-x={s} title={(`v${743}`) as string} {...(await aw(5))} {...rest} {...{ icon: <i title={ext.t()} />, title: ext.t() }}>{s() > 1 || <C icon={<i onClick={mk(s())} />} />}</li> : null}</p>',
    'const A = async () => <><p onInput={() => use({ s })} key="k" style="color: red" {...{ render() { return <b>{s}</b> } }} {...{ icon: <i title={ext.t()} />, title: ext.t() }} {...(await aw(5))} {...make(<b>{ext.x()}</b>)}>{cfg.on && <em class="s">static</em>}</p></>',
    'const A = async () => <main title={(s + s) as string} {...{ s }}><div title="t3" class="c0" render={() => <Show when={s}><b>x</b></Show>} {...{ s, onClick: () => show(<C v={s} w={s()}>{s}</C>) }} {...(await aw(5))}><C v={await aw(14)} w={s} /></div></main>',
    'const A = async () => <p onFocusIn={() => void 0} class="c3" {...(await aw(5))} key="k" title={ext.t()} {...make(<b>{ext.x()}</b>)}>{ext() ? await aw(12) : <b>x</b>}</p>',
    'const A = async () => <ul tabIndex={-1} {...(ext.on ? make() : null)} class="c0" onFocusIn={() => s.set(s + 1)} {...rest} {...(await aw(5))} onClick={ext.once(ext.go)}>{s() ? await aw(12) : <b>x</b>}<span>{(await aw(17))!}</span></ul>',
    'const A = async () => <main><div data-x={717} onClick={s?.set} {...make()} data-fn={() => <Show when={s}><b>x</b></Show>} {...(await aw(5))} {...{ s }} title={(await aw(9)) as string} title="own"><C onPick={(s).set} /></div></main>',
  ])('a generated element: %s', (element) => {
    const src = `import { signal } from '@pyreon/reactivity'\nconst s = signal(0)\n${element}`
    for (const [label, mode] of MODES) {
      const outs = compileAll(src, mode)
      if (outs.length === 2) expect(outs[1], label).toBe(outs[0])
      expect(outs[0]!.match(/await aw/g)?.length, label).toBe(src.match(/await aw/g)?.length)
      expect(outs[0], label).toContain('{..._wrapSpread((await aw(5)), 1)}')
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
