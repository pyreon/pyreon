/**
 * A `<Show>` boundary runs before the bindings it owns.
 *
 * One write (`user.set(null)`, a logout) reaches both the boundary's `when`
 * and a binding inside it that reads `user()!.email`. The boundary must run
 * first: going false disposes the binding, which then never runs against the
 * null. Before, the order depended on which edge to `user` was linked first:
 *   - the PR's core ran the binding first when it ALSO read a computed over
 *     `user` that something earlier had read (a header's `displayName`), and
 *     the write threw, leaving the stale `<p>` in the DOM;
 *   - main ran it first when `when` read a module-level computed, and threw.
 * All four cells, through the runtime `h()` path AND the compiled `_tpl`
 * path (real `transformJSX`), must neither throw nor leave the `<p>`.
 */
import { transformJSX } from '@pyreon/compiler'
import { transformSync } from 'oxc-transform'
import { _lc, h, Show } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { _setText, bindPolymorphicText, mount } from '../index'
import { _bindDirect, _tpl } from '../template'

type User = { name: string; email: string } | null

const WHEN = ['signal accessor', 'module-level computed'] as const
const CHILD = ['direct read', 'shared computed + direct read'] as const

function setup(when: (typeof WHEN)[number], child: (typeof CHILD)[number]) {
  const user = signal<User>({ name: 'ann', email: 'a@x' })
  const isIn = computed(() => user() !== null)
  const displayName = computed(() => user()?.name ?? '')
  // Something read these first (a header, a guard), so their edges to `user`
  // are linked before the boundary's and the binding's.
  if (child !== 'direct read') displayName()
  if (when === 'module-level computed') isIn()
  const whenFn = when === 'module-level computed' ? isIn : () => user() !== null

  return { user, displayName, whenFn }
}

function runCell(mountShow: (root: HTMLElement) => void, user: ReturnType<typeof signal<User>>) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  mountShow(root)
  const before = root.querySelector('p')?.textContent ?? null
  let threw: unknown = null
  try {
    user.set(null)
  } catch (err) {
    threw = err
  }
  const afterNull = root.querySelector('p')
  user.set({ name: 'bob', email: 'b@x' })
  const afterBob = root.querySelector('p')?.textContent ?? null
  root.remove()

  return { before, threw, afterNull, afterBob }
}

describe('<Show> runs before the bindings it owns (runtime h())', () => {
  for (const when of WHEN) {
    for (const child of CHILD) {
      it(`when: ${when} · child: ${child}`, () => {
        const { user, displayName, whenFn } = setup(when, child)
        const text =
          child === 'direct read' ? () => (user() as NonNullable<User>).email : () => `${displayName()} ${(user() as NonNullable<User>).email}`
        const res = runCell((root) => {
          mount(h('div', null, h(Show, { when: whenFn }, h('p', null, text))), root)
        }, user)
        expect(res.threw).toBeNull()
        expect(res.afterNull).toBeNull()
        expect(res.before).toContain('a@x')
        expect(res.afterBob).toContain('b@x')
      })
    }
  }
})

describe('<Show> runs before the bindings it owns (compiled _tpl, real transformJSX)', () => {
  for (const when of WHEN) {
    for (const child of CHILD) {
      it(`when: ${when} · child: ${child}`, () => {
        const { user, displayName, whenFn } = setup(when, child)
        const expr = child === 'direct read' ? 'user().email' : "displayName() + ' ' + user().email"
        // The whole boundary through the real compiler, as an app's source is:
        // the child becomes `_lc(() => _tpl(…))`, and the JSX the compiler
        // leaves (the component) goes through the JSX transform after it.
        const { code } = transformJSX(`const view = () => <div><Show when={whenFn}><p>{${expr}}</p></Show></div>`, 'show-owner-first.tsx')
        expect(code).toContain('_lc(')
        expect(code).toContain('_tpl(')
        const js = transformSync('show-owner-first.tsx', code.replace(/^import\s+.*$/gm, ''), {
          jsx: { runtime: 'classic', pragma: 'h', pragmaFrag: 'Fragment' },
        }).code
        const view = new Function('h', 'Show', '_lc', '_tpl', 'bindPolymorphicText', 'user', 'displayName', 'whenFn', `${js}\nreturn view`)(
          h,
          Show,
          _lc,
          _tpl,
          bindPolymorphicText,
          user,
          displayName,
          whenFn,
        ) as () => unknown
        const res = runCell((root) => {
          mount(view() as never, root)
        }, user)
        expect(res.threw).toBeNull()
        expect(res.afterNull).toBeNull()
        expect(res.before).toContain('a@x')
        expect(res.afterBob).toContain('b@x')
      })
    }
  }
})

describe('an owned compiled direct binding runs after its boundary', () => {
  // `{n().toFixed(2)}` compiles to `_bindDirect(n, (v) => _setText(t, v.toFixed(2)))`:
  // a direct updater that evaluates code on the value. Direct updaters run in
  // the direct tier, ahead of every watcher, so inside a `<Show>` it ran
  // before the boundary that was about to remove it and threw on `n.set(null)`.
  // Created under an owner it is a tracked render binding now.
  it('`<Show when={() => n() !== null}>{n().toFixed(2)}</Show>`: n.set(null) neither throws nor leaves the text', () => {
    // `n` is declared in the compiled source, so the compiler knows it is a signal.
    const { code } = transformJSX(
      `const n = signal(1)\nconst view = () => <div><Show when={() => n() !== null}><p>{n().toFixed(2)}</p></Show></div>`,
      'show-owner-first-direct.tsx',
    )
    expect(code).toContain('_bindDirect(n,')
    const js = transformSync('show-owner-first-direct.tsx', code.replace(/^import\s+.*$/gm, ''), {
      jsx: { runtime: 'classic', pragma: 'h', pragmaFrag: 'Fragment' },
    }).code
    const { view, n } = new Function('h', 'Show', '_lc', '_tpl', '_bindDirect', '_setText', 'signal', `${js}\nreturn { view, n }`)(
      h,
      Show,
      _lc,
      _tpl,
      _bindDirect,
      _setText,
      signal,
    ) as { view: () => unknown; n: ReturnType<typeof signal<number | null>> }
    const root = document.createElement('div')
    document.body.appendChild(root)
    mount(view() as never, root)
    expect(root.querySelector('p')?.textContent).toBe('1.00')
    expect(() => n.set(null)).not.toThrow()
    expect(root.querySelector('p')).toBeNull()
    n.set(3)
    expect(root.querySelector('p')?.textContent).toBe('3.00')
    root.remove()
  })
})

describe('a continuation that mounts after its owner ran stays owned (async component)', () => {
  // Review 2 of #4715: the resolved subtree of an async component mounts in a
  // microtask, after the `<Show>` that owns it ran. It must re-enter that owner
  // (`_runWithOwner`), exactly as it re-enters the context owner, or its
  // bindings belong to nobody and run before the `<Show>` on `user.set(null)`.
  for (const mode of ['mount', 'hydrate'] as const) {
    it(`${mode}: user.set(null) neither throws nor leaves the async child`, async () => {
      const { renderToString } = await import('@pyreon/runtime-server')
      const { hydrateRoot } = await import('../index')
      const user = signal<User>({ name: 'ann', email: 'a@x' })
      // Linked early (a header reads it), so it precedes the <Show> on `user`.
      const shared = computed(() => user()?.name ?? '')
      shared()
      const AsyncChild = async () => {
        await Promise.resolve()
        return h('p', null, () => `${shared()} ${user()!.email}`)
      }
      const App = () => h('div', null, h(Show, { when: () => user() !== null }, h(AsyncChild as never, null)))
      const root = document.createElement('div')
      document.body.appendChild(root)
      if (mode === 'hydrate') {
        root.innerHTML = await renderToString(h(App, null))
        hydrateRoot(root, h(App, null))
      } else mount(h(App, null), root)
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
      expect(root.querySelector('p')?.textContent).toBe('ann a@x')
      expect(() => user.set(null)).not.toThrow()
      expect(root.querySelector('p')).toBeNull()
      root.remove()
    })
  }
})

describe('owned writers do not reorder an unrelated reader (review 2 of #4715)', () => {
  // 100 <For> rows, each with an effect on `theme` that reports into a
  // shared `measured` counter, and a class binding on `theme`. One top-level
  // layout effect reads `measured`. The "shallower first" rule ran the
  // reader after every row, opened a pass per row and hit MAX_PASSES:
  // 33/100 rows re-measured, 68 stale classes, 33 reader runs.
  it('theme change: every row re-measures, no stale class, the reader runs once more', async () => {
    const { For } = await import('@pyreon/core')
    const { effect } = await import('@pyreon/reactivity')
    const theme = signal('light')
    const measured = signal(0)
    const rows = signal(Array.from({ length: 100 }, (_, i) => i))
    let rowRuns = 0
    const Row = (props: { i: number }) => {
      effect(() => {
        theme()
        rowRuns++
        measured.update((n) => n + 1)
      })

      return h('li', { class: () => theme(), 'data-i': props.i })
    }
    const root = document.createElement('ul')
    document.body.appendChild(root)
    mount(h(For as never, { each: rows, by: (r: number) => r }, ((i: number) => h(Row, { i })) as never) as never, root)
    let layoutRuns = 0
    const layout = effect(() => {
      measured()
      layoutRuns++
    })
    rowRuns = 0
    layoutRuns = 0
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    theme.set('dark')
    expect(rowRuns).toBe(100)
    expect(root.querySelectorAll('li.light').length).toBe(0)
    expect(root.querySelectorAll('li.dark').length).toBe(100)
    expect(layoutRuns).toBe(1)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
    layout.dispose()
    root.remove()
  })
})
