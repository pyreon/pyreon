/**
 * Disposed nodes are released (leak class: a disposed node still strongly
 * reachable).
 *
 * The pre-graph core kept the last written signal and the computed it fed
 * reachable after `scope.stop()` until some later write replaced them: a
 * `WeakRef` to each survived `dispose()` + `gc()`. Small per graph, but it pins
 * whatever value the signal held, and it is what made that core look fast on
 * js-reactivity-benchmark's S update cases (the retained nodes kept V8's hidden
 * classes alive across samples; see the benchmarks guide, "Third-party
 * reactivity gate").
 *
 * The shape is the benchmark's: a scope owns N signals, a computed over them
 * and an effect reading it; a batched write, a read, then `stop()`.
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
function graph(n: number): WeakRef<object>[] {
  const scope = effectScope()
  const refs: WeakRef<object>[] = []
  scope.runInScope(() => {
    const sources = Array.from({ length: n }, () => signal(1))
    const sum = computed(() => sources.reduce((t, s) => t + s(), 0))
    let seen = 0
    effect(() => {
      seen = sum()
    })
    batch(() => sources[0]!.set(2))
    if (sum() !== n + 1 || seen !== n + 1) throw new Error('graph did not settle')
    for (const s of sources) refs.push(new WeakRef(s))
    refs.push(new WeakRef(sum))
  })
  scope.stop()

  return refs
}

describe('dispose releases every node', () => {
  it('no signal or computed of a stopped scope survives gc', async () => {
    const refs: WeakRef<object>[] = []
    for (let i = 0; i < 10; i++) refs.push(...graph(20))
    expect(await countCollected(refs)).toBe(refs.length)
  })
})
