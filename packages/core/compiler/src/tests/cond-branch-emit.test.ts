/**
 * The `_cond` emit for a conditional JSX child (`{T ? A : B}`, `{T && A}`)
 * inside a template, every encoding and every fallback, through BOTH backends
 * (the Rust binary must produce the same bytes when it is installed).
 *
 * `_cond` keeps the mounted branch while the test's truthiness holds, and
 * builds a branch once per flip, untracked — so it is emitted ONLY when
 * evaluating each branch provably makes no eager reactive read. Anything else
 * keeps the `_mountSlot(() => (…))` emit, which re-evaluates the whole
 * expression on every change.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformJSX } from '../index'
import { transformJSX_JS } from '../jsx'

type NativeTransform = (code: string, filename: string, ssr: boolean, knownSignals: string[] | null) => { code: string }

let nativeTransform: NativeTransform | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativeTransform = (
    createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as {
      transformJsx: NativeTransform
    }
  ).transformJsx
} catch {
  // Native not available — the JavaScript backend is still checked.
}

function emit(src: string, knownSignals: string[] = []): string {
  const js = transformJSX_JS(src, 'cond.tsx', { knownSignals }).code
  if (nativeTransform) expect(nativeTransform(src, 'cond.tsx', false, knownSignals).code).toBe(js)
  return js
}

/** The `_cond(...)` line of the output (one per case). */
function condLine(out: string): string {
  const line = out.split('\n').find((l) => l.includes('_cond('))
  expect(line, out).toBeDefined()
  return (line as string).trim()
}

describe('_cond emit — encodings', () => {
  it('the maplist row: direct test with receiver, static HTML branches, sole', () => {
    const out = emit(
      `const App = (props) => <For each={props.rows} by={(r) => r.id}>{(row) => <tr><td class="status">{row.done() ? <span class="done">done</span> : <em class="todo">todo</em>}</td></tr>}</For>`,
    )
    expect(condLine(out)).toBe(
      'const __d0 = _cond(row.done, "<span class=\\"done\\">done</span>", "<em class=\\"todo\\">todo</em>", __e0, __p0, 1, row);',
    )
    expect(out).toMatch(/import \{ _tpl, _cond \} from "@pyreon\/runtime-dom"/)
    expect(out).not.toContain('_mountSlot')
  })

  it('a bare signal call passes the signal itself (no receiver)', () => {
    const out = emit(`const on = signal(true)\nconst App = () => <div><b/>{on() ? <i>a</i> : <u>b</u>}</div>`, ['on'])
    expect(condLine(out)).toBe('const __d0 = _cond(on, "<i>a</i>", "<u>b</u>", __root, __p0);')
  })

  it('a bare known signal (auto-call) passes the signal itself', () => {
    const out = emit(`const on = signal(true)\nconst App = () => <div>{on ? <i>a</i> : null}</div>`, ['on'])
    expect(condLine(out)).toBe('const __d0 = _cond(on, "<i>a</i>", null, __root, __p0, 1);')
  })

  it('a member test that is not sole passes 0 for sole and the receiver', () => {
    const out = emit(`const App = (props) => <For each={props.rows} by={(r) => r.id}>{(row) => <p><b/>{row.done() ? <i>a</i> : null}</p>}</For>`)
    expect(condLine(out)).toBe('const __d0 = _cond(row.done, "<i>a</i>", null, __root, __p0, 0, row);')
  })

  it('any other test is a thunk; a deeper member chain is a thunk (its receiver would re-read a getter)', () => {
    expect(condLine(emit(`const App = (props) => <div>{props.n > 5 ? <i>a</i> : null}</div>`))).toBe(
      'const __d0 = _cond(() => (props.n > 5), "<i>a</i>", null, __root, __p0, 1);',
    )
    expect(
      condLine(emit(`const App = (props) => <For each={props.rows} by={(r) => r.id}>{(row) => <p>{row.data.done() ? <i>a</i> : null}</p>}</For>`)),
    ).toBe('const __d0 = _cond(() => (row.data.done()), "<i>a</i>", null, __root, __p0, 1);')
  })

  it('`T && A`: the false side is 0 (the test value itself renders)', () => {
    const out = emit(`const n = signal(0)\nconst App = () => <div>{n() && <i>a</i>}</div>`, ['n'])
    expect(condLine(out)).toBe('const __d0 = _cond(n, "<i>a</i>", 0, __root, __p0, 1);')
  })

  it('literal arms: null/undefined/booleans render nothing; strings and numbers are thunks', () => {
    const out = emit(`const on = signal(true)\nconst App = () => <div>{on() ? <i>a</i> : undefined}{on() ? false : <i>b</i>}{on() ? "yes" : <i>c</i>}{on() ? 3 : <i>d</i>}</div>`, ['on'])
    const lines = out.split('\n').filter((l) => l.includes('_cond(')).map((l) => l.trim())
    expect(lines).toEqual([
      'const __d0 = _cond(on, "<i>a</i>", null, __root, __p0);',
      'const __d1 = _cond(on, null, "<i>b</i>", __root, __p1);',
      'const __d2 = _cond(on, () => "yes", "<i>c</i>", __root, __p2);',
      'const __d3 = _cond(on, () => 3, "<i>d</i>", __root, __p3);',
    ])
  })

  it('a templated branch with bindings, a component and a fragment are thunks over the walked branch', () => {
    const out = emit(
      `const on = signal(true)\nconst x = signal(1)\nconst App = () => <div><p>{on() ? <i class={x()}>a</i> : <Comp v={x()}/>}</p><p>{on() ? <>a<b/></> : null}</p></div>`,
      ['on', 'x'],
    )
    expect(out).toContain('_cond(on, () => (_tpl("<i>a</i>", (__root) => {')
    // The component and the fragment stay JSX on the h() path (lowered downstream).
    expect(out).toContain('})), () => (<Comp v={_rpd(x)}/>), __e0, __p0, 1);')
    expect(out).toContain('_cond(on, () => (<>a<b/></>), null, __e1, __p1, 1);')
  })

  it('a self-closing element stays on h() (a thunk over the hoisted node), as outside a conditional', () => {
    const out = emit(`const on = signal(true)\nconst App = () => <div>{on() ? <input class="big"/> : <span>s</span>}</div>`, ['on'])
    expect(condLine(out)).toBe('const __d0 = _cond(on, () => (<input class="big"/>), "<span>s</span>", __root, __p0, 1);')
  })

  it('the arrow form `{() => (T ? A : B)}` lowers like the bare conditional', () => {
    const bare = condLine(emit(`const on = signal(true)\nconst App = () => <div>{on() ? <i>a</i> : <b>b</b>}</div>`, ['on']))
    const arrow = condLine(emit(`const on = signal(true)\nconst App = () => <div>{() => (on() ? <i>a</i> : <b>b</b>)}</div>`, ['on']))
    expect(arrow).toBe(bare)
    expect(condLine(emit(`const App = (props) => <p>{() => props.on && <Comp v={props.v}/>}</p>`))).toBe(
      'const __d0 = _cond(() => (props.on), () => (<Comp v={_pp(props, "v")}/>), 0, __root, __p0, 1);',
    )
  })

  it('an SVG-root branch is a thunk (its HTML parses only inside an <svg> wrapper)', () => {
    const out = emit(`const on = signal(true)\nconst App = () => <div>{on() ? <circle r="1"></circle> : null}</div>`, ['on'])
    expect(condLine(out)).toContain('_cond(on, () => (_tplNs("<circle r=\\"1\\"></circle>", () => null, 2)), null,')
  })
})

describe('_cond emit — a handler that is read when the event fires', () => {
  it.each([
    ['<button onClick={props.save}>b</button>', 'props.save'],
    ['<button onClick={x() ? save : undefined}>b</button>', 'x() ? save : undefined'],
  ])('%s is no eager read', (arm, handler) => {
    const out = emit(`const App = (props) => <div>{on() ? ${arm} : null}</div>`, ['on', 'x'])
    expect(condLine(out)).toContain('_cond(on, () => (_tpl("<button>b</button>"')
    expect(out).toContain(`__ev_click = (__ev) => ((${handler}) || undefined)?.(__ev);`)
  })
})

describe('_cond emit — fallbacks keep _mountSlot', () => {
  const keeps = (src: string, known: string[] = ['on', 'x']) => {
    const out = emit(`const on = signal(true)\nconst x = signal(1)\n${src}`, known)
    expect(out).not.toContain('_cond(')
    expect(out).toContain('_mountSlot(')
  }

  it('a handler, ref or key that reads a signal eagerly', () => {
    keeps(`const App = () => <div>{on() ? <button onClick={mk(x())}>b</button> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Comp onPick={mk(x())}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <i ref={pick(x())}>b</i> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <i key={x()}>b</i> : null}</div>`)
  })

  it('JSX evaluated eagerly inside an attribute value is checked like the branch itself (review of #5041)', () => {
    keeps(`const App = () => <div>{on() ? <Panel icon={<i onClick={mk(x())}/>}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Panel icon={<i ref={mk(x())}/>}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Panel icon={<i key={x()}/>}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Panel icon={<i {...attrs()}/>}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Panel icon={<Icon onPick={mk(x())}/>}/> : null}</div>`)
  })

  it('eagerness is the emitter\'s: an array / object holding JSX that reads is wrapped in _rp, so it is deferred', () => {
    for (const src of [
      `const App = () => <div>{on() ? <Panel items={[<i onClick={mk(x())}/>]}/> : null}</div>`,
      `const App = () => <div>{on() ? <Panel slots={{ a: <i key={x()}/> }}/> : null}</div>`,
    ]) {
      const out = emit(`const on = signal(true)\nconst x = signal(1)\n${src}`, ['on', 'x'])
      expect(out).toContain('_rp(() => (')
      expect(out).toContain('_cond(')
    }
  })

  it('a deferred attribute value holding JSX is fine (the emit wraps it)', () => {
    const out = emit(`const on = signal(true)\nconst x = signal(1)\nconst App = () => <div>{on() ? <Panel icon={x() ? <i>a</i> : null}/> : null}</div>`, ['on', 'x'])
    expect(out).toContain('_cond(')
  })

  it('a spread attribute or spread child', () => {
    keeps(`const App = (props) => <div>{on() ? <i {...props}>b</i> : null}</div>`)
    keeps(`const App = (props) => <div>{on() ? <Comp {...props}/> : null}</div>`)
  })

  it('a non-JSX, non-literal arm (a call, an identifier, a nested conditional)', () => {
    keeps(`const App = () => <div>{on() ? renderIt() : <i>b</i>}</div>`)
    expect(emit(`const on = signal(true)\nconst el = <i>e</i>\nconst App = () => <div>{on() ? el : null}</div>`, ['on'])).not.toContain('_cond(')
    keeps(`const App = () => <div>{on() ? <i>a</i> : x() ? <b>b</b> : null}</div>`)
  })

  // Final review of #5041: `isDynamic` cannot see a read behind a store proxy,
  // a getter or a constructor, so an eager position admits only expressions
  // that provably read nothing (the conservative rule, `condStaticExpr`).
  it('a member access, call, new, tagged template, optional chain or member tag in an eager position', () => {
    keeps(`const App = () => <div>{on() ? <span title={store.label}>a</span> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <span>{store.label}</span> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Label text={store.label}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Label text={new Box().x}/> : null}</div>`)
    // (a tagged template as a prop is wrapped in _rp, so deferred; `key` is eager)
    keeps(`const App = () => <div>{on() ? <i key={tag\`x\`}>a</i> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Label text={a?.b}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Label text={[...list]}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <Label text={'k' in store}/> : null}</div>`)
    keeps(`const App = () => <div>{on() ? <ui.Panel/> : null}</div>`)
    keeps(`const App = (props) => <For each={props.rows} by={(r) => r.id}>{(row) => <p>{row.done() ? <Todo id={row.id}/> : null}</p>}</For>`)
  })

  // The one difference between `<Ns.Comp/>` and `<NsComp/>`: reading `Ns.Comp` can
  // read a signal, wherever in the branch the tag stands. The last two are elements
  // that `fuzz-equivalence.test.ts` came up with.
  it.each([
    ['<ui.Panel/>', '<Panel/>'],
    ['<ul><ui.Panel/></ul>', '<ul><Panel/></ul>'],
    ['<ul title="t1" class="c1">text24<><Ns.Comp0 /></></ul>', '<ul title="t1" class="c1">text24<><NsComp0 /></></ul>'],
    [
      '<a title="t9"><><Ns.Comp0 class="c9">{`v${"t7"}`}</Ns.Comp0><Comp9>{() => <b onClick={() => on.set(false)}>x</b>}</Comp9></>text80</a>',
      '<a title="t9"><><NsComp0 class="c9">{`v${"t7"}`}</NsComp0><Comp9>{() => <b onClick={() => on.set(false)}>x</b>}</Comp9></>text80</a>',
    ],
  ])('a member tag keeps _mountSlot, a plain one gets _cond: %s', (member, plain) => {
    const app = (branch: string) => emit(`const on = signal(true)\nconst App = () => <div>{on() ? ${branch} : null}</div>`, ['on'])
    expect(app(member)).toContain('_mountSlot(() => (on() ? ')
    expect(app(member)).not.toContain('_cond(')
    expect(app(plain)).toContain('_cond(on, () => (')
    expect(app(plain)).not.toContain('_mountSlot(')
  })

  it('literals, operators, locals, function and object literals in an eager position still lower', () => {
    for (const src of [
      `const local = 'x'\nconst App = () => <div>{on() ? <span title={\`t\${local}\`} data-n={1 + 2}>a</span> : null}</div>`,
      `const App = () => <div>{on() ? <Label text="t" style={{ color: 'red' }} items={[1, 2]} onPick={() => store.label}/> : null}</div>`,
      `const local = 1\nconst App = () => <div>{on() ? <Label n={local > 0 ? local : -local}/> : null}</div>`,
    ]) {
      expect(emit(`const on = signal(true)\n${src}`, ['on'])).toContain('_cond(')
    }
  })

  it('an async arrow child (it returns a promise, not the conditional)', () => {
    const out = emit(`const on = signal(true)\nconst App = () => <div>{async () => (on() ? <i>a</i> : null)}</div>`, ['on'])
    expect(out).not.toContain('_cond(')
    expect(out).toContain('_mountSlot(async () =>')
  })

  it('an arrow child with parameters, or a block body', () => {
    keeps(`const App = () => <div>{(v) => (on() ? <i>a</i> : null)}</div>`)
    keeps(`const App = () => <div>{() => { return on() ? <i>a</i> : null }}</div>`)
  })

  it('`T || B` and `T ?? B`', () => {
    keeps(`const App = () => <div>{x() || <i>b</i>}</div>`)
    keeps(`const App = () => <div>{x() ?? <i>b</i>}</div>`)
  })

  it('a test that is not dynamic, or that builds JSX', () => {
    const out = emit(`const flag = true\nconst x = signal(1)\nconst App = () => <div>{flag ? <i>{x()}</i> : null}</div>`, ['x'])
    expect(out).not.toContain('_cond(')
    keeps(`const App = () => <div>{pick(<b/>) ? <i>a</i> : null}</div>`)
  })

  it('inside SVG content (the branch keeps the h() path)', () => {
    keeps(`const App = () => <svg><g>{on() ? <circle r="1"/> : null}</g><rect/></svg>`)
  })
})

describe('_cond emit — SSR is unchanged', () => {
  it('the SSR emit has no _cond', () => {
    const src = `const on = signal(true)\nconst App = () => <div>{on() ? <i>a</i> : <b>b</b>}</div>`
    const js = transformJSX_JS(src, 'cond.tsx', { ssr: true, knownSignals: ['on'] }).code
    expect(js).not.toContain('_cond')
    if (nativeTransform) expect(nativeTransform(src, 'cond.tsx', true, ['on']).code).toBe(js)
  })
})

describe('_cond emit — Plain Mode', () => {
  // The Plain Mode pre-pass runs inside transformJSX before the backend: a
  // state read becomes a tracked call, so the same purity rule decides.
  const HEADER = `'use plain'\nimport { state } from '@pyreon/core/plain'\nlet n = state(6)\n`

  it('an accepted shape lowers to _cond', () => {
    const out = transformJSX(`${HEADER}export const App = () => <div>{n > 5 ? <i>big</i> : <b>small</b>}</div>`, 'plain.tsx').code
    expect(out).toContain('_cond(')
  })

  it('a branch whose handler reads state at render keeps _mountSlot', () => {
    const out = transformJSX(`${HEADER}export const App = () => <div>{n > 5 ? <i onClick={mk(n)}>big</i> : null}</div>`, 'plain.tsx').code
    expect(out).not.toContain('_cond(')
    expect(out).toContain('_mountSlot(')
  })
})
