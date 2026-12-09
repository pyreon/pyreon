/**
 * Disposed nodes are released: after `scope.stop()` and `gc()`, a `WeakRef` to
 * every signal and computed the scope owned is cleared (leak class: a disposed
 * node still strongly reachable), on the development and the production paths.
 *
 * Shapes: js-reactivity-benchmark's S update case (N signals, one unobserved
 * computed over them, batched writes to the first, a read after each) and the
 * same graph with an effect reading the computed.
 *
 * A contract lock, not a regression test: the pre-graph core passes it too. A
 * survivor probe in a plain script once reported that core's last written
 * signal alive; the heap snapshot's only retainer was V8's WeakRef
 * keep-during-job list (the probe), not the library.
 */
import { describe, expect, it } from 'vitest'
import { batch, computed, effect, effectScope, signal } from '../index'

async function countCollected(refs: WeakRef<object>[]): Promise<number> {
  const gc = (globalThis as { gc?: () => void }).gc
  if (!gc) throw new Error('this test requires --expose-gc (see vitest.config.ts execArgv)')
  for (let i = 0; i < 10; i++) {
    gc()
    await new Promise((r) => setTimeout(r, 0))
  }

  return refs.reduce((n, r) => n + (r.deref() === undefined ? 1 : 0), 0)
}

/** One graph, built, written, read and stopped; returns WeakRefs to its nodes. */
function graph(n: number, observed: boolean): WeakRef<object>[] {
  const scope = effectScope()
  const refs: WeakRef<object>[] = []
  scope.runInScope(() => {
    const sources = Array.from({ length: n }, () => signal(1))
    const sum = computed(() => sources.reduce((t, s) => t + s(), 0))
    let seen = n
    if (observed)
      {effect(() => {
        seen = sum()
      })}
    for (let w = 2; w < 6; w++) {
      batch(() => sources[0]!.set(w))
      if (sum() !== n - 1 + w || seen !== (observed ? n - 1 + w : n))
        {throw new Error('graph did not settle')}
    }
    for (const s of sources) refs.push(new WeakRef(s))
    refs.push(new WeakRef(sum))
  })
  scope.stop()

  return refs
}

describe('dispose releases every node', () => {
  for (const prod of [false, true]) {
    for (const observed of [false, true]) {
      it(`${prod ? 'production' : 'development'}, ${observed ? 'observed' : 'unobserved'} computed: no node of a stopped scope survives gc`, async () => {
        // The dev gates are live reads in source, so this runs the production
        // paths (the pre-graph core retained only there).
        const prev = process.env.NODE_ENV
        if (prod) process.env.NODE_ENV = 'production'
        const refs: WeakRef<object>[] = []
        try {
          for (let i = 0; i < 10; i++) refs.push(...graph(1000, observed))
        } finally {
          if (prev === undefined) delete process.env.NODE_ENV
          else process.env.NODE_ENV = prev
        }
        expect(await countCollected(refs)).toBe(refs.length)
      })
    }
  }
})
