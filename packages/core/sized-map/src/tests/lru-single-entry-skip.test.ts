/**
 * `get` on an LRU map skips the delete+set re-insert when the map holds a
 * single entry (its key is already the tail). That must be invisible: this
 * seeded differential runs random
 * get/set/delete/clear sequences against a reference model (a plain array
 * holding keys oldest → newest) and compares the full key ORDER after every
 * operation — eviction order is the whole contract of an LRU.
 */
import { SizedMap } from '../index'

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

class ReferenceLru {
  order: number[] = []
  values = new Map<number, number>()
  constructor(readonly max: number) {}

  get(k: number): number | undefined {
    if (!this.values.has(k)) return undefined
    this.order.splice(this.order.indexOf(k), 1)
    this.order.push(k)

    return this.values.get(k)
  }

  set(k: number, v: number): void {
    if (this.values.has(k)) this.order.splice(this.order.indexOf(k), 1)
    else if (this.order.length >= this.max) this.values.delete(this.order.shift()!)
    this.order.push(k)
    this.values.set(k, v)
  }

  delete(k: number): void {
    if (!this.values.has(k)) return
    this.order.splice(this.order.indexOf(k), 1)
    this.values.delete(k)
  }

  clear(): void {
    this.order = []
    this.values.clear()
  }
}

describe('SizedMap LRU single-entry skip — order matches a reference LRU', () => {
  for (let seed = 1; seed <= 200; seed++) {
    it(`seed ${seed}`, () => {
      const r = rng(seed)
      const max = 1 + Math.floor(r() * 6)
      const m = new SizedMap<number, number>({ maxEntries: max, lru: true })
      const ref = new ReferenceLru(max)
      for (let step = 0; step < 300; step++) {
        const k = Math.floor(r() * (max + 3))
        const op = r()
        // Bias toward repeated gets on the same key — the case the skip targets.
        if (op < 0.45) expect(m.get(k)).toBe(ref.get(k))
        else if (op < 0.8) {
          m.set(k, step)
          ref.set(k, step)
        } else if (op < 0.97) {
          m.delete(k)
          ref.delete(k)
        } else {
          m.clear()
          ref.clear()
        }
        expect([...m.keys()]).toEqual(ref.order)
      }
    })
  }
})
