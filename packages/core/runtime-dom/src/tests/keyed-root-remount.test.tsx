/**
 * A keyed `.map()` row (`<li key={id}>`) compiles to `_tpl(html, bind, 1, key)`,
 * a `RemountableItem`. Its cleanup disposes the bindings and marks it dead. When
 * the SAME item objects are mounted again through the keyed reconciler — a
 * memoised keyed mapping behind `{() => open() ? rows() : null}`, closed and
 * reopened, or a kept item that leaves the list and comes back — the row must
 * be rebuilt, not re-inserted with its disposed bindings.
 *
 * The item revives itself: its first `el` read after the cleanup ran builds a
 * fresh clone and binds it, so every consumer (`mountChild`, the keyed
 * reconciler's `renderInto`, hydration's swap arm, kinetic / Transition's
 * mount-time `el` reads) mounts a live row without a check of its own. Teardown
 * paths therefore read `el` BEFORE calling the cleanup.
 *
 * Bisect-verified (2026-12-01), each half reverted alone:
 *  - `RemountableItem.built()` without the dead check: 8 fail on stale text
 *    (`expected 'a' to be 'b'`, `expected 'b1,a2,b3' to be 'b1,b2,b3'`,
 *    compiled `expected 'row 1,row 2,row 3' to be 'one,row 2,three'`).
 *  - `mountChild`'s teardown reading `native.el` after the cleanup: 4 fail (the
 *    read rebuilds: `{ built: 2, disposed: 1 }`, and the live row is left in
 *    the DOM: `expected 'ab' to be 'b'`).
 *  - hydration's NativeItem teardown reading `native.el` after the cleanup:
 *    both hydration specs fail with `{ built: 2, disposed: 1 }`.
 * Before the fix, the keyed specs failed with the same stale-text assertions
 * (the unkeyed ones passed: `mountChild` revived, `renderInto` did not).
 */
import { transformJSX } from '@pyreon/compiler'
import { Fragment, h, _lc } from '@pyreon/core'
import type { NativeItem, VNodeChild } from '@pyreon/core'
import { _bind, signal } from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it } from 'vitest'
import {
  _bindText,
  _mountSlot,
  _setAttr,
  _setChild,
  _tpl,
  bindPolymorphicText,
  hydrateRoot,
  mount,
} from '../index'

afterEach(() => {
  document.body.innerHTML = ''
})

/** The runtime accepts NativeItems anywhere a child goes; `VNodeChild` does not name them. */
const child = (fn: () => unknown): VNodeChild => fn as unknown as VNodeChild

function host(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

/** One `<li>` row whose bind counts its builds and its disposals. */
function row(label: ReturnType<typeof signal<string>>, key: string | null, counts: { built: number; disposed: number }) {
  return _tpl(
    '<li> </li>',
    (r) => {
      counts.built++
      const d = _bindText(label, r.firstChild as Text)
      return () => {
        counts.disposed++
        d()
      }
    },
    1,
    key,
  )
}

describe('keyed remountable row: same item mounted again through the keyed list', () => {
  it('a keyed array closed and reopened rebuilds its rows (bindings live)', () => {
    const label = signal('a')
    const counts = { built: 0, disposed: 0 }
    const arr: NativeItem[] = [row(label, 'k1', counts)]
    const open = signal(true)
    const el = host()
    const dispose = mount(child(() => (open() ? arr : null)), el)
    expect(el.textContent).toBe('a')
    const first = el.querySelector('li')

    open.set(false)
    expect(el.querySelector('li')).toBeNull()
    // The first build's cleanup ran exactly once, and nothing rebuilt on teardown.
    expect(counts).toEqual({ built: 1, disposed: 1 })

    open.set(true)
    label.set('b')
    expect(el.textContent).toBe('b')
    const second = el.querySelector('li')
    expect(second).not.toBe(first)
    expect(counts).toEqual({ built: 2, disposed: 1 })

    // Disposing the remounted list disposes the NEW build, once.
    dispose()
    expect(counts).toEqual({ built: 2, disposed: 2 })
    expect(el.querySelector('li')).toBeNull()
    label.set('c')
    expect(second!.textContent).toBe('b')
  })

  it('an unkeyed array closed and reopened stays correct', () => {
    const label = signal('a')
    const counts = { built: 0, disposed: 0 }
    const arr: NativeItem[] = [row(label, null, counts)]
    const open = signal(true)
    const el = host()
    const dispose = mount(child(() => (open() ? arr : null)), el)
    open.set(false)
    open.set(true)
    label.set('b')
    expect(el.textContent).toBe('b')
    dispose()
    expect(counts.built).toBe(counts.disposed)
  })

  it('only SOME items reused: kept-and-returning rows rebuild, new rows build once', () => {
    const labels = [signal('a1'), signal('a2'), signal('a3')]
    const counts = [0, 1, 2].map(() => ({ built: 0, disposed: 0 }))
    const items = labels.map((l, i) => row(l, `k${i}`, counts[i]!))
    const list = signal<NativeItem[]>([items[0]!, items[1]!])
    const el = host()
    const dispose = mount(child(() => list()), el)
    const text = () => [...el.querySelectorAll('li')].map((li) => li.textContent).join(',')
    expect(text()).toBe('a1,a2')

    // k1 leaves (its item is disposed, dead); k2 arrives.
    list.set([items[0]!, items[2]!])
    expect(counts[1]).toEqual({ built: 1, disposed: 1 })
    // The SAME k1 item object comes back.
    list.set([items[0]!, items[1]!, items[2]!])
    expect(text()).toBe('a1,a2,a3')
    labels[1]!.set('b2')
    labels[0]!.set('b1')
    labels[2]!.set('b3')
    expect(text()).toBe('b1,b2,b3')
    expect(counts[1]).toEqual({ built: 2, disposed: 1 })
    // The kept rows were never rebuilt.
    expect(counts[0]).toEqual({ built: 1, disposed: 0 })
    expect(counts[2]).toEqual({ built: 1, disposed: 0 })

    dispose()
    for (const c of counts) expect(c.built).toBe(c.disposed)
  })

  it('reading el after teardown does not build (mountChild captures el first)', () => {
    const label = signal('a')
    const counts = { built: 0, disposed: 0 }
    const item = row(label, null, counts)
    const open = signal(true)
    const el = host()
    // A lone item (not an array) goes through mountChild's NativeItem branch.
    const dispose = mount(child(() => (open() ? item : null)), el)
    open.set(false)
    expect(counts).toEqual({ built: 1, disposed: 1 })
    // A second cleanup before the next use disposes nothing.
    item.cleanup?.()
    expect(counts).toEqual({ built: 1, disposed: 1 })
    expect(el.querySelector('li')).toBeNull()
    open.set(true)
    label.set('b')
    expect(el.textContent).toBe('b')
    dispose()
    expect(counts).toEqual({ built: 2, disposed: 2 })
  })
})

describe('keyed remountable row: hydration teardown', () => {
  // Hydration's NativeItem arm (adopted and swapped) reads `el` before the
  // cleanup, so tearing a hydrated item down neither builds it again nor leaves
  // the server node behind.
  for (const [name, server] of [
    ['adopted', '<li>a</li>'],
    ['swapped (server node mismatches)', '<p>x</p>'],
  ] as const) {
    it(`${name}: dispose disposes the one build and removes its element`, () => {
      const label = signal('a')
      const counts = { built: 0, disposed: 0 }
      const item = row(label, 'k1', counts)
      const el = host()
      el.innerHTML = server
      const dispose = hydrateRoot(el, item as unknown as VNodeChild)
      label.set('b')
      expect(el.textContent).toBe('b')
      dispose()
      expect(counts).toEqual({ built: 1, disposed: 1 })
      expect(el.querySelector('li')).toBeNull()
    })
  }
})

// ─── Through the real compiler ───────────────────────────────────────────────

const CLIENT = {
  _tpl,
  _bind,
  _bindText,
  _mountSlot,
  _setAttr,
  _setChild,
  bindPolymorphicText,
  h,
  Fragment,
  _lc,
  signal,
}

const lower = (code: string) =>
  transformSync(code.replace(/^import[^\n]*\n/gm, '').replace(/^export\s+/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code

function compile<T>(source: string, scope: Record<string, unknown>): { code: string; App: T } {
  const { code } = transformJSX(source, 'keyed-remount.tsx', {})
  const deps = { ...CLIENT, ...scope }
  const App = new Function(...Object.keys(deps), `${lower(code)}\nreturn App`)(...Object.values(deps)) as T

  return { code, App }
}

type Row = { id: number; label: ReturnType<typeof signal<string>> }

// Two real shapes of "a memoised keyed mapping behind a reactive open/close".
// The component returning an accessor reaches the keyed reconciler
// (`mountAccessorChild` → `mountKeyedList` → `mountFor`'s `renderInto`), which
// was stale. The template hole lowers to `bindPolymorphicText`, which remounts
// through `mountChild` and was already correct: kept as the parity control.
const SOURCES = {
  'component returning an accessor (keyed reconciler)': `
const App = (props) => {
  const mapped = memoRows((r) => <li key={r.id}>{r.label()}</li>)
  return () => (props.open() ? mapped() : null)
}
`,
  'template hole (polymorphic text, mountChild)': `
const App = (props) => {
  const mapped = memoRows((r) => <li key={r.id}>{r.label()}</li>)
  return <div>{() => (props.open() ? mapped() : null)}</div>
}
`,
}

describe.each(Object.entries(SOURCES))('keyed remountable row, compiled: %s', (_name, source) => {
  function setup(n: number) {
    const rows: Row[] = Array.from({ length: n }, (_, i) => ({ id: i + 1, label: signal(`row ${i + 1}`) }))
    const list = signal(rows)
    // Maps each row object once and returns the cached item afterwards.
    const memoRows = (fn: (r: Row) => VNodeChild) => {
      const cache = new Map<Row, VNodeChild>()
      return () =>
        list().map((r) => {
          let v = cache.get(r)
          if (v === undefined) cache.set(r, (v = fn(r)))
          return v
        })
    }
    const { code, App } = compile<(p: unknown) => VNodeChild>(source, { memoRows })
    const open = signal(true)
    const el = host()
    const dispose = mount(h(App as never, { open }), el)
    const text = () => [...el.querySelectorAll('li')].map((li) => li.textContent).join(',')

    return { code, rows, list, open, el, dispose, text }
  }

  it('emits a keyed remountable template for the row', () => {
    const { code, dispose } = setup(1)
    expect(code).toContain(', 1, r.id)')
    dispose()
  })

  it('close and reopen: every row keeps updating', () => {
    const { rows, open, text, dispose } = setup(3)
    expect(text()).toBe('row 1,row 2,row 3')
    open.set(false)
    expect(text()).toBe('')
    open.set(true)
    expect(text()).toBe('row 1,row 2,row 3')
    rows[0]!.label.set('one')
    rows[2]!.label.set('three')
    expect(text()).toBe('one,row 2,three')
    dispose()
    expect(text()).toBe('')
  })

  it('a row removed and re-added (same mapped item) keeps updating', () => {
    const { rows, list, text, dispose } = setup(3)
    list.set([rows[0]!, rows[2]!])
    expect(text()).toBe('row 1,row 3')
    list.set([rows[0]!, rows[1]!, rows[2]!])
    rows[1]!.label.set('two')
    expect(text()).toBe('row 1,two,row 3')
    dispose()
  })
})
