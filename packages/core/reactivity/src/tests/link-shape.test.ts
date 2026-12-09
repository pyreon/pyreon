/**
 * Dependency edges are plain objects from ONE literal site, with one key
 * order, on every path that creates them (first link, an edge inserted after a
 * branch flip, a repeated read after a flip, a reorder, an unobserved
 * computed). A class instance's hidden class lives only while an instance
 * does, so after a full teardown and a major GC every rebuilt graph paid a
 * re-optimization of the core (js-reactivity-benchmark S update1000to1
 * 4.2 vs 2.2 ms, #4715). `scripts/link-map.mjs` (`bun run check:link-map`)
 * additionally checks `%HaveSameMap` across these edges.
 */
import { describe, expect, it } from 'vitest'
import { computed, effect, signal } from '../index'

type Edge = { ns: Edge | null } & Record<string, unknown>

function edgesOf(source: unknown): Edge[] {
  const out: Edge[] = []
  for (let l = (source as { _sh: Edge | null })._sh; l !== null; l = l.ns) out.push(l)
  return out
}

describe('dependency edges', () => {
  it('are plain objects with the same keys in the same order on every creating path', () => {
    const a = signal(1)
    const b = signal(2)
    const c = signal(0)
    const e = effect(() => {
      if (c() % 2) {
        b()
        a()
        b()
      } else {
        a()
        b()
      }
    })
    c.set(1)
    const k = computed(() => a() + b())
    k()
    const edges = [...edgesOf(a), ...edgesOf(b), ...edgesOf(c)]
    expect(edges.length).toBeGreaterThanOrEqual(5)
    for (const x of edges) {
      expect(Object.getPrototypeOf(x)).toBe(Object.prototype)
      expect(Object.keys(x)).toEqual(['dep', 'sub', 'nd', 'ps', 'ns'])
    }
    e.dispose()
  })
})
