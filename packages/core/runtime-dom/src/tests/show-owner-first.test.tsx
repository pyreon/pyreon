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
import { _lc, h, Show } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { bindPolymorphicText, mount } from '../index'
import { _tpl } from '../template'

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
        const { code } = transformJSX(`const make = () => <p>{${expr}}</p>`, 'show-owner-first.tsx')
        const body = code.replace(/^import\s+.*$/gm, '').trim()
        // The child template is compiled (`_tpl` + a text binding), as an app's would be.
        expect(body).toContain('_tpl(')
        const make = new Function('_tpl', 'bindPolymorphicText', 'user', 'displayName', `${body}\nreturn make`)(
          _tpl,
          bindPolymorphicText,
          user,
          displayName,
        ) as () => unknown
        const res = runCell((root) => {
          mount(h('div', null, h(Show, { when: whenFn }, _lc(make as never))), root)
        }, user)
        expect(res.threw).toBeNull()
        expect(res.afterNull).toBeNull()
        expect(res.before).toContain('a@x')
        expect(res.afterBob).toContain('b@x')
      })
    }
  }
})
