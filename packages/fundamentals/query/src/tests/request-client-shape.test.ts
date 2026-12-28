// @vitest-environment node
//
// `QueryClient`, `QueryCache` and `MutationCache` are request-scoped on a
// server by wrapping every member of TanStack's prototypes (`request-client.ts`).
// The wrappers are enumerated from the prototypes, so a new METHOD in a later
// `@tanstack/query-core` 5.x (a caret range) is covered on its own. What
// enumeration cannot cover is state that does not live there — an own instance
// field, an arrow-function field — so a call to it would reach the module
// client's own cache during a request, which is the leak #4998 fixed. This file
// fails when TanStack's shape moves outside what the wrappers cover.
import {
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
} from '@tanstack/query-core'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { MutationCache, QueryCache, QueryClient } from '../index'
import { _wrapMembers } from '../request-client'

const WHAT_TO_DO =
  'TanStack QueryClient / QueryCache / MutationCache changed shape. Every member a caller can reach must be ' +
  'routed through `_target(this)` in packages/fundamentals/query/src/request-client.ts, or a server request reads ' +
  'and writes the module client (#4998). Extend `_wrapMembers` / `wrapChain` there to cover the new member (an own ' +
  'instance field: route it per request, and review the `own` field lists of the kinds), then update this lock.'

/** TanStack's prototype chain below Object.prototype, nearest first. */
function chain(proto: object): object[] {
  const out: object[] = []
  for (let at: object | null = proto; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    out.push(at)
  }

  return out
}

/** Names on `core`'s chain whose wrapper on `ours` is missing or is TanStack's own member. */
function unwrapped(core: object, ours: object): string[] {
  return chain(core).flatMap((level) =>
    Object.getOwnPropertyNames(level).filter((name) => {
      if (name === 'constructor') return false
      const theirs = Object.getOwnPropertyDescriptor(level, name)!
      const mine = Object.getOwnPropertyDescriptor(ours, name)
      if (mine === undefined) return true
      if (theirs.get !== undefined || theirs.set !== undefined) {
        // Compare only the halves TanStack defines (a getter-only accessor has no setter on either side).
        return (
          (theirs.get !== undefined && mine.get === theirs.get) || (theirs.set !== undefined && mine.set === theirs.set)
        )
      }

      return typeof mine.value !== 'function' || mine.value === theirs.value
    }),
  )
}

const KINDS = [
  { name: 'QueryClient', core: CoreQueryClient, ours: QueryClient, depth: 1 },
  { name: 'QueryCache', core: CoreQueryCache, ours: QueryCache, depth: 2 },
  { name: 'MutationCache', core: CoreMutationCache, ours: MutationCache, depth: 2 },
] as const

describe('TanStack’s classes stay inside what the request wrappers cover', () => {
  for (const { name, core, ours, depth } of KINDS) {
    it(`${name}: the prototype chain is the one the wrappers walk`, () => {
      // QueryClient: its own prototype only; the caches: their prototype and Subscribable's.
      expect(chain(core.prototype).length, WHAT_TO_DO).toBe(depth)
    })

    it(`${name}: every member on the chain is the constructor, a method or an accessor (no data fields)`, () => {
      const odd = chain(core.prototype).flatMap((level) =>
        Object.getOwnPropertyNames(level).filter((member) => {
          if (member === 'constructor') return false
          const desc = Object.getOwnPropertyDescriptor(level, member)!

          return typeof desc.value !== 'function' && desc.get === undefined && desc.set === undefined
        }),
      )
      expect(odd, WHAT_TO_DO).toEqual([])
      expect(chain(core.prototype).flatMap((level) => Object.getOwnPropertySymbols(level)), WHAT_TO_DO).toEqual([])
    })

    it(`${name}: every member on the chain is wrapped on Pyreon’s class`, () => {
      expect(unwrapped(core.prototype, ours.prototype), WHAT_TO_DO).toEqual([])
    })
  }

  it('own fields: no request state on a client (it is in #private fields); the caches’ are the reviewed ones', () => {
    expect(Reflect.ownKeys(new CoreQueryClient()), WHAT_TO_DO).toEqual([])
    // `_transferKey` is the `transferKey` of the config: a string or `false`, the same for every request.
    const own = new QueryClient({ transferKey: 'admin' })
    expect(Reflect.ownKeys(own), 'Pyreon’s QueryClient adds one instance field').toEqual(['_transferKey'])
    expect(own._transferKey).toBe('admin')
    // `Reflect.ownKeys`: non-enumerable and symbol fields count too. These are
    // made fresh on each request's cache by TanStack's constructor, and none is
    // shared with the user's cache. A new one must be reviewed for sharing.
    for (const cache of [new CoreQueryCache(), new CoreMutationCache(), new QueryCache(), new MutationCache()]) {
      expect(Reflect.ownKeys(cache).map(String).sort(), WHAT_TO_DO).toEqual(['config', 'listeners', 'subscribe'])
    }
  })
})

describe('the lock’s own comparison', () => {
  it('a getter-only accessor that is wrapped is not reported (the undefined setters are not compared)', () => {
    const core = {
      get value(): number {
        return 1
      },
    }
    const ours = {}
    _wrapMembers(core, ours)
    expect(unwrapped(core, ours)).toEqual([])
    expect(unwrapped(core, {}), 'a missing wrapper is reported').toEqual(['value'])
  })
})

describe('accessors are routed too (if TanStack ever adds one)', () => {
  it('a getter and a setter run on the request’s client inside a request, on the instance outside', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      class Probe extends QueryClient {}
      const members = {
        get self(): unknown {
          return this
        },
        set mark(value: string) {
          ;(this as unknown as { marked?: string }).marked = value
        },
      }
      _wrapMembers(members, Probe.prototype)
      const client = new Probe() as Probe & { self: unknown; mark: string; marked?: string }
      expect(client.self).toBe(client)
      const inside = await runWithRequestContext(async () => {
        client.mark = 'in-request'

        return client.self as { marked?: string }
      })
      expect(inside).not.toBe(client)
      expect(inside).toBeInstanceOf(CoreQueryClient)
      expect(inside.marked).toBe('in-request')
      expect(client.marked, 'the setter did not write the module client').toBeUndefined()
    } finally {
      warn.mockRestore()
    }
  })
})

describe('plain data fields are not wrapped', () => {
  it('a data field on the source is left off the target (state never lives on a prototype)', () => {
    const onto = {}
    _wrapMembers({ count: 1, read() {} }, onto)
    expect(Object.getOwnPropertyNames(onto)).toEqual(['read'])
  })
})
