// Two hand-written sets are load-bearing for the emit's honesty. Both are
// "closed by something outside this repo", which is the only condition under
// which enumerating is better than the usual hand-maintained silent hole — and
// both need a gate that FAILS when the outside thing moves, or the enumeration
// rots into exactly that hole.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TS_UTILITY_TYPE_NAMES } from '../parse'
import { IN_PLACE_METHODS } from '../in-place-methods'
import { UNMAPPED_ARRAY_METHODS, UNMAPPED_STRING_METHODS } from '../unlowered-props'

const SRC = resolve(import.meta.dirname, '..')

describe('TS_UTILITY_TYPE_NAMES is the complete lib.es5.d.ts set', () => {
  // Transcribed from the TypeScript handbook's "Utility Types" chapter. If a
  // future TS release adds one, this list is what has to move — and the
  // failure lands here rather than as a `Foo<…>` leaking into emitted Swift.
  const DOCUMENTED = [
    'Awaited', 'Capitalize', 'ConstructorParameters', 'Exclude', 'Extract',
    'InstanceType', 'Lowercase', 'NoInfer', 'NonNullable', 'Omit',
    'OmitThisParameter', 'Parameters', 'Partial', 'Pick', 'Readonly', 'Record',
    'Required', 'ReturnType', 'ThisParameterType', 'ThisType', 'Uncapitalize',
    'Uppercase',
  ]
  it('matches exactly — no name dropped, none invented', () => {
    expect([...TS_UTILITY_TYPE_NAMES].sort()).toEqual([...DOCUMENTED].sort())
  })
  it('is non-empty (an empty set would make every utility type leak silently)', () => {
    expect(TS_UTILITY_TYPE_NAMES.length).toBeGreaterThan(15)
  })
})

describe('the unmapped-method sets stay in sync with the emitters', () => {
  const swift = readFileSync(join(SRC, 'emit-swift.ts'), 'utf8')
  const kotlin = readFileSync(join(SRC, 'emit-kotlin.ts'), 'utf8')
  const all = [...UNMAPPED_ARRAY_METHODS, ...UNMAPPED_STRING_METHODS]

  // Every String method PMTC meets lowers today, so only the array half has names left.
  it('the array half is non-empty', () => {
    expect(UNMAPPED_ARRAY_METHODS.length).toBeGreaterThan(5)
  })

  // The direction that rots: someone MAPS one of these and forgets to remove
  // it, so the emitter both lowers it correctly and warns that it cannot.
  // An in-place method (`pop`, `shift`, `unshift`) lowers on a place receiver only, in the in-place helper, which
  // returns before the verbatim fallthrough that warns; on any other receiver it stays named. Its `case`s live in the
  // helper's form builders and nowhere else.
  const outsideInPlace = (src: string, helpers: readonly string[]): string => {
    let rest = src
    for (const helper of helpers) {
      const start = rest.indexOf(`function ${helper}(`)
      expect(start, `${helper} exists`).toBeGreaterThan(-1)
      const end = rest.indexOf('\nfunction ', start + 1)
      rest = rest.slice(0, start) + (end === -1 ? '' : rest.slice(end))
    }

    return rest
  }
  const swiftRest = outsideInPlace(swift, ['swiftInPlaceForm'])
  const kotlinRest = outsideInPlace(kotlin, ['kotlinListInPlaceForm', 'kotlinFieldNextList'])
  it.each(all)('`%s` has no `case` in either emitter (it would be double-handled)', (m) => {
    const pattern = new RegExp(`case '${m}':`)
    const [sw, kt] = IN_PLACE_METHODS.has(m) ? [swiftRest, kotlinRest] : [swift, kotlin]
    expect(pattern.test(sw), `emit-swift.ts has case '${m}'`).toBe(false)
    expect(pattern.test(kt), `emit-kotlin.ts has case '${m}'`).toBe(false)
  })

  it('the two halves do not overlap (a name belongs to one receiver kind)', () => {
    const dup = UNMAPPED_ARRAY_METHODS.filter((m) => UNMAPPED_STRING_METHODS.includes(m))
    expect(dup).toEqual([])
  })
})
