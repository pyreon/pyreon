/**
 * Real-mount parity for `<Async>` and `use()`.
 *
 * The unit tests in `@pyreon/core` call the component / composer directly. Per
 * test-environment-parity, contracts that only exist once something is MOUNTED
 * need a real-`h()` counterpart: that the accessor `Async` returns is re-run by
 * the renderer on source change, and that the runtime invokes a `use()` ref with
 * `null` on unmount so directive cleanups actually run.
 *
 * NOTE: this package's vitest config applies no JSX transform — every `.tsx`
 * test here either builds JSX from a string through `transformJSX`, or calls
 * `h()` directly. Authoring literal JSX in this directory fails at import
 * analysis, not at assertion time.
 */
import { query } from '@pyreon/test-utils'
import { Async, For, h, use, type AsyncLike, type Directive } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { describe, expect, test, vi } from 'vitest'
import { mount } from '../index'

interface State<T> {
  pending?: boolean
  error?: unknown
  data?: T
}

function signalSource<T>(initial: State<T> = { pending: true }): {
  src: AsyncLike<T>
  set: (s: State<T>) => void
} {
  const state = signal<State<T>>(initial)
  return {
    src: {
      pending: () => state().pending === true,
      error: () => state().error,
      data: () => state().data,
    },
    set: (s) => state.set(s),
  }
}

const items = (rows: () => string[]) =>
  h('ul', { class: 'list' }, h(For<string>, { each: rows, by: (r: string) => r, children: (r: string) => h('li', null, r, h('input', null)) }))

describe('<Async> — mounted', () => {
  test('re-renders through pending → error → empty → data → pending', () => {
    const host = document.createElement('div')
    const { src, set } = signalSource<string[]>()

    mount(
      h(Async<AsyncLike<string[]>>, {
        of: src,
        pending: h('p', { class: 'p' }, 'loading'),
        error: (e: unknown) => h('p', { class: 'e' }, String(e)),
        empty: h('p', { class: 'm' }, 'none'),
        children: items,
      }),
      host,
    )

    expect(host.querySelector('.p')).not.toBeNull()

    set({ error: 'boom' })
    expect(host.querySelector('.e')!.textContent).toBe('boom')
    expect(host.querySelector('.p')).toBeNull()

    set({ data: [] })
    expect(host.querySelector('.m')).not.toBeNull()

    set({ data: ['a', 'b'] })
    expect(host.querySelectorAll('li')).toHaveLength(2)
    expect(host.querySelector('.m')).toBeNull()

    // back to pending without data — the rendered rows must not survive
    set({ pending: true })
    expect(host.querySelectorAll('li')).toHaveLength(0)
    expect(host.querySelector('.p')).not.toBeNull()
  })

  test('new data updates the content in place: rows keep their element and what was typed', () => {
    const host = document.createElement('div')
    const { src, set } = signalSource<string[]>({ data: ['a'] })
    mount(h(Async<AsyncLike<string[]>>, { of: src, error: () => 'E', empty: 'none', children: items }), host)

    const row = query<HTMLLIElement>(host, 'li')
    query<HTMLInputElement>(host, 'input').value = 'typed'

    set({ data: ['a', 'b'] })
    expect(host.querySelectorAll('li')).toHaveLength(2)
    expect(host.querySelector('li')).toBe(row)
    expect(query<HTMLInputElement>(host, 'input').value).toBe('typed')

    // A reload that is on its way, and one that fails, leave the content alone.
    set({ pending: true, data: ['a', 'b'] })
    expect(host.querySelector('li')).toBe(row)
    set({ error: 'boom', data: ['a', 'b'] })
    expect(host.querySelector('li')).toBe(row)
    expect(host.textContent).not.toContain('E')
  })

  test('content that reads the first row never sees an empty list while it is taken down', () => {
    const host = document.createElement('div')
    const { src, set } = signalSource<string[]>({ data: ['a'] })
    const seen: unknown[] = []
    const first = (rows: () => string[]) =>
      h('p', null, () => {
        const row = rows()[0]
        seen.push(row)

        return row!.toUpperCase()
      })
    mount(h(Async<AsyncLike<string[]>>, { of: src, empty: 'none', children: first }), host)
    expect(host.textContent).toBe('A')

    set({ data: [] })
    expect(host.textContent).toBe('none')
    set({ data: ['b'] })
    expect(host.textContent).toBe('B')
    set({ pending: true })
    expect(host.textContent).toBe('')
    expect(seen).not.toContain(undefined)
  })

  test('an empty array with no `empty` prop reaches children', () => {
    const host = document.createElement('div')
    const { src, set } = signalSource<string[]>()
    mount(h(Async<AsyncLike<string[]>>, { of: src, children: items }), host)
    set({ data: [] })
    expect(host.querySelector('.list')).not.toBeNull()
    expect(host.querySelectorAll('li')).toHaveLength(0)
  })
})

describe('use() — mounted', () => {
  test('attaches every directive to the real element and cleans up on unmount', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const outside = vi.fn()
    const key = vi.fn()
    const attached: HTMLElement[] = []

    const record: Directive = (el) => {
      attached.push(el)
    }
    const clickOutside =
      (cb: () => void): Directive =>
      (el) => {
        const handler = (e: Event) => {
          if (!el.contains(e.target as Node)) cb()
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
      }
    const hotkey =
      (map: Record<string, () => void>): Directive =>
      (el) => {
        const handler = (e: Event) => map[(e as KeyboardEvent).key]?.()
        el.addEventListener('keydown', handler)
        return () => el.removeEventListener('keydown', handler)
      }

    const dispose = mount(
      h(
        'div',
        { class: 'panel', ref: use(record, clickOutside(outside), hotkey({ Escape: key })) },
        'panel',
      ),
      host,
    )

    const el = query<HTMLElement>(host, '.panel')
    expect(attached).toEqual([el]) // the REAL element, not a placeholder

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(key).toHaveBeenCalledTimes(1)

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(outside).toHaveBeenCalledTimes(1)

    dispose()
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(outside).toHaveBeenCalledTimes(1) // cleanup ran — no leaked listener
    host.remove()
  })
})
