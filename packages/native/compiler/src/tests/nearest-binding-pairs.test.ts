// Every place of the emitters that looks a name up asks whose name it is where it stands: nearest-binding-pairs.ts,
// with 0 differences and no exceptions.
//
// A run takes each outer and each nearer binding at least once, and every 61st pair besides, under one of the four
// names. `PYREON_ALL_PAIRS=1` takes every pair under every name, which is what a change to the emitters' lookups needs.
import { describe, expect, it } from 'vitest'
import { bodyPairs, componentPairs, copiedPairs, differencesOf, propPairs, type Pair } from './nearest-binding-pairs'

const isEveryPair = process.env.PYREON_ALL_PAIRS === '1'

/**
 * `id` is a member of every SwiftUI view, so a module binding of that name has a second name on iOS; `size` is not one.
 * `signal` is an export of the framework, and a runtime has a function `compact`: while a file is compiled, a binding has
 * another name than a prop with the same one (`own-names.ts`).
 */
const NAMES = ['id', 'size', 'signal', 'compact'] as const

const KINDS: readonly (readonly [what: string, pairs: (name: string) => Pair[], count: number])[] = [
  ['a binding of the module or the component', componentPairs, 3570],
  ['the same in code that is copied', copiedPairs, 1834],
  ['the body of a store, a model and a function of the file', bodyPairs, 1042],
  ['a prop read as `props.id`', propPairs, 176],
]

/** The pairs that the name at `at` of `NAMES` has in this run. */
function takenBy(at: number, pairs: readonly Pair[]): Pair[] {
  const seen = new Set<string>()

  return pairs.filter(({ id }, i) => {
    const parts = id.split(' × ')
    const isNew = parts.some((part) => !seen.has(part))
    for (const part of parts) seen.add(part)

    return isEveryPair || (i % NAMES.length === at && (isNew || i % 61 === 0))
  })
}

describe('another name for the outer binding changes nothing but that name', () => {
  for (const [at, name] of NAMES.entries()) {
    it.each(KINDS)(`${name}: %s`, (_, pairsFor, count) => {
      const pairs = pairsFor(name)
      expect(pairs.length).toBeGreaterThanOrEqual(count)
      expect(differencesOf(takenBy(at, pairs), name)).toEqual([])
    }, 180_000)
  }
})
