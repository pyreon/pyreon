// Every teardown path of `mountReactive` (`nodes.ts`) must leave no nodes, no
// live subscriber, and run each mounted value's cleanup EXACTLY once.
//
// The boundary holds the mounted content's cleanup as `Cleanup | null` — `null`
// while nothing is mounted — and three sites read it: the re-run teardown, the
// generation guard after a mount, and the disposer. Each path below is pinned
// twice: once against `mountReactive` directly with a mount callback that
// counts its own cleanups, and once through the real `h()` + `mount()` path
// (an accessor child, which hands structural values to `mountReactive`) with
// `onUnmount` counting.
//
// Bisect-verified mutations of `mountReactive` (each fails the named specs):
// - teardown no longer resets the cleanup to `null` → the cleanup runs again on
//   the next run or at dispose: "dispose after an empty value", the nested and
//   the real-h() re-run specs (`expected { a: 2 } to deeply equal { a: 1 }`)
// - teardown calls the cleanup without the `null` check → the first run's
//   `TypeError` is swallowed by the effect and nothing mounts: 8 specs
//   (`expected [] to deeply equal [ 'a' ]`)
// - `runtime.cleanup` emitted outside the teardown's `null` check → the counter
//   is over by one per run with nothing mounted: 3 direct specs
//   (`expected 1 to be undefined`)
// - disposer calls the cleanup without the `null` check → `TypeError:
//   currentCleanup is not a function` at dispose: 3 specs that dispose empty
// - disposer skips the cleanup → content survives dispose: 6 specs
//   (`expected {} to deeply equal { a: 1 }`)
// - generation guard always keeps the run's own cleanup → the stale subtree
//   stays beside the newer one: both re-entrant specs
//   (`expected [ 'a', 'b' ] to deeply equal [ 'b' ]`)
import { h, onUnmount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount } from '../index'
import { mountReactive } from '../nodes'

const g = globalThis as { __pyreon_count__?: ((name: string, n?: number) => void) | undefined }
let counts: Record<string, number>
let prevSink: typeof g.__pyreon_count__

beforeEach(() => {
  counts = {}
  prevSink = g.__pyreon_count__
  g.__pyreon_count__ = (name: string, n = 1) => {
    counts[name] = (counts[name] ?? 0) + n
  }
})

afterEach(() => {
  g.__pyreon_count__ = prevSink
})

/**
 * A mount callback that inserts one text node per value and counts how often
 * each value's cleanup runs. `onMount` lets a spec act while the mount is still
 * on the stack (a re-entrant write).
 */
function countingMount(onMount?: (value: VNodeChild) => void) {
  const cleanups: Record<string, number> = {}
  const fn = (value: VNodeChild, p: Node, a: Node | null) => {
    const key = String(value)
    const node = document.createTextNode(key)
    p.insertBefore(node, a)
    onMount?.(value)

    return () => {
      cleanups[key] = (cleanups[key] ?? 0) + 1
      node.parentNode?.removeChild(node)
    }
  }

  return { fn, cleanups }
}

/** Element children other than comments (the boundary's marker). */
function content(el: Node): string[] {
  return [...el.childNodes].filter((n) => n.nodeType !== 8).map((n) => n.textContent ?? '')
}

describe('mountReactive cleanup paths (direct)', () => {
  it('dispose while mounted runs the cleanup once and removes content and marker', () => {
    const v = signal<string>('a')
    let reads = 0
    const el = document.createElement('div')
    const m = countingMount()
    const dispose = mountReactive(
      () => {
        reads++
        return v()
      },
      el,
      null,
      m.fn,
    )
    expect(content(el)).toEqual(['a'])
    dispose()
    expect(m.cleanups).toEqual({ a: 1 })
    expect(el.childNodes.length).toBe(0)
    expect(counts['runtime.cleanup']).toBe(1)
    // No live subscriber: a later write does not re-run the accessor.
    const before = reads
    v.set('b')
    expect(reads).toBe(before)
    expect(el.childNodes.length).toBe(0)
  })

  it('re-run replacing content runs the previous cleanup once per replacement', () => {
    const v = signal<string | null>(null)
    const el = document.createElement('div')
    const m = countingMount()
    // First run mounts nothing: no cleanup exists to run or count.
    const dispose = mountReactive(() => v(), el, null, m.fn)
    expect(content(el)).toEqual([])
    expect(counts['runtime.cleanup']).toBeUndefined()

    v.set('a')
    expect(content(el)).toEqual(['a'])
    expect(counts['runtime.cleanup']).toBeUndefined()

    v.set('b')
    expect(content(el)).toEqual(['b'])
    expect(m.cleanups).toEqual({ a: 1 })
    expect(counts['runtime.cleanup']).toBe(1)

    dispose()
    expect(m.cleanups).toEqual({ a: 1, b: 1 })
    expect(counts['runtime.cleanup']).toBe(2)
    expect(el.childNodes.length).toBe(0)
  })

  it('dispose after an empty value does not run the earlier cleanup again', () => {
    const v = signal<string | null>('a')
    const el = document.createElement('div')
    const m = countingMount()
    const dispose = mountReactive(() => v(), el, null, m.fn)
    v.set(null)
    expect(content(el)).toEqual([])
    expect(m.cleanups).toEqual({ a: 1 })
    // A second empty-ish run (false is also "nothing mounted").
    v.set(false as never)
    expect(m.cleanups).toEqual({ a: 1 })
    dispose()
    expect(m.cleanups).toEqual({ a: 1 })
    expect(counts['runtime.cleanup']).toBe(1)
    expect(el.childNodes.length).toBe(0)
  })

  it('a nested boundary is torn down exactly once by its parent', () => {
    const outer = signal<string | null>('o')
    const inner = signal<string>('i1')
    let innerReads = 0
    const el = document.createElement('div')
    const leaf = countingMount()
    const innerDisposals: number[] = []
    const dispose = mountReactive(
      () => outer(),
      el,
      null,
      (_value, p, a) => {
        const d = mountReactive(
          () => {
            innerReads++
            return inner()
          },
          p,
          a,
          leaf.fn,
        )

        return () => {
          innerDisposals.push(1)
          d()
        }
      },
    )
    inner.set('i2')
    expect(content(el)).toEqual(['i2'])
    expect(leaf.cleanups).toEqual({ i1: 1 })

    // The parent re-runs to an empty value: the nested boundary goes with it.
    outer.set(null)
    expect(innerDisposals.length).toBe(1)
    expect(leaf.cleanups).toEqual({ i1: 1, i2: 1 })
    expect(el.childNodes.length).toBe(1) // the outer marker only
    const before = innerReads
    inner.set('i3')
    expect(innerReads).toBe(before)

    dispose()
    expect(innerDisposals.length).toBe(1)
    expect(leaf.cleanups).toEqual({ i1: 1, i2: 1 })
    expect(el.childNodes.length).toBe(0)
  })

  it('a stale run superseded by a re-entrant run discards its own mount', () => {
    const v = signal<string>('a')
    const el = document.createElement('div')
    // Mounting 'a' writes the dependency, re-running the boundary while the
    // outer run's mount is still on the stack.
    const m = countingMount((value) => {
      if (value === 'a') v.set('b')
    })
    const dispose = mountReactive(() => v(), el, null, m.fn)
    expect(content(el)).toEqual(['b'])
    expect(m.cleanups).toEqual({ a: 1 })

    v.set('c')
    expect(content(el)).toEqual(['c'])
    expect(m.cleanups).toEqual({ a: 1, b: 1 })

    dispose()
    expect(m.cleanups).toEqual({ a: 1, b: 1, c: 1 })
    expect(el.childNodes.length).toBe(0)
  })
})

describe('mountReactive cleanup paths (real h() + mount)', () => {
  function app(show: () => string | null, unmounts: Record<string, number>) {
    const Child = (props: { name: string }) => {
      const name = props.name
      onUnmount(() => {
        unmounts[name] = (unmounts[name] ?? 0) + 1
      })

      return h('b', null, name)
    }

    return h('p', null, () => {
      const s = show()
      return s === null ? null : h(Child, { name: s })
    })
  }

  it('re-run, empty value and dispose each unmount the previous child once', () => {
    const show = signal<string | null>('a')
    const unmounts: Record<string, number> = {}
    const el = document.createElement('div')
    const dispose = mount(app(show, unmounts), el)
    expect(counts['runtime.mountReactive']).toBe(1)
    expect(el.querySelectorAll('b').length).toBe(1)

    show.set('b')
    expect(unmounts).toEqual({ a: 1 })
    expect(el.querySelector('b')?.textContent).toBe('b')

    show.set(null)
    expect(unmounts).toEqual({ a: 1, b: 1 })
    expect(el.querySelectorAll('b').length).toBe(0)

    dispose()
    expect(unmounts).toEqual({ a: 1, b: 1 })
    expect(el.innerHTML).toBe('')
  })

  it('dispose while mounted unmounts the child once and stops the boundary', () => {
    const show = signal<string | null>('a')
    const unmounts: Record<string, number> = {}
    const el = document.createElement('div')
    const dispose = mount(app(show, unmounts), el)
    dispose()
    expect(unmounts).toEqual({ a: 1 })
    expect(el.innerHTML).toBe('')
    show.set('b')
    expect(el.innerHTML).toBe('')
    expect(unmounts).toEqual({ a: 1 })
  })

  it('a child whose mount re-enters the boundary leaves only the newer subtree', () => {
    const show = signal<string | null>('a')
    const unmounts: Record<string, number> = {}
    const el = document.createElement('div')
    const Writer = () => {
      onUnmount(() => {
        unmounts.a = (unmounts.a ?? 0) + 1
      })

      return h('b', { ref: (node: Element | null) => node && show.peek() === 'a' && show.set('b') }, 'a')
    }
    const Other = () => {
      onUnmount(() => {
        unmounts.b = (unmounts.b ?? 0) + 1
      })

      return h('b', null, 'b')
    }
    const dispose = mount(
      h('p', null, () => {
        const s = show()
        return s === null ? null : s === 'a' ? h(Writer, null) : h(Other, null)
      }),
      el,
    )
    expect([...el.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['b'])
    expect(unmounts).toEqual({ a: 1 })
    dispose()
    expect(unmounts).toEqual({ a: 1, b: 1 })
    expect(el.innerHTML).toBe('')
  })
})
