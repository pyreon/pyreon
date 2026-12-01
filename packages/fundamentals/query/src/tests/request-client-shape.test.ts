// @vitest-environment node
//
// `QueryClient` is request-scoped on a server by wrapping every member of
// TanStack's `QueryClient.prototype` (`request-client.ts`). The wrappers are
// enumerated from the prototype, so a new METHOD in a later `@tanstack/query-core`
// 5.x (a caret range) is covered on its own. What enumeration cannot cover is a
// member that does not live there — an inherited base class, an own instance
// field, an arrow-function field — so a call to it would reach the module
// client's own cache during a request, which is the leak #4998 fixed. This file
// fails when TanStack's shape moves outside what the wrappers cover.
import { MutationCache, QueryCache, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '../index'
import { _wrapMembers } from '../request-client'

const proto = CoreQueryClient.prototype

const WHAT_TO_DO =
  'TanStack QueryClient changed shape. Every member a caller can reach on a client must be routed through ' +
  '`_target(this)` in packages/fundamentals/query/src/request-client.ts, or a server request reads and writes the ' +
  'module client (#4998). Extend `_wrapMembers` there to cover the new member (an inherited base class: wrap ' +
  'its prototype too; an own instance field: route it per request, and review `coreOwnKeys`), then update this lock.'

describe('TanStack QueryClient stays inside what the request wrappers cover', () => {
  it('(a) the prototype inherits nothing but Object.prototype', () => {
    expect(Object.getPrototypeOf(proto), WHAT_TO_DO).toBe(Object.prototype)
  })

  it('(b) every own prototype member is the constructor, a method or an accessor (no data fields)', () => {
    const odd = Object.getOwnPropertyNames(proto).filter((name) => {
      if (name === 'constructor') return false
      const desc = Object.getOwnPropertyDescriptor(proto, name)!

      return typeof desc.value !== 'function' && desc.get === undefined && desc.set === undefined
    })
    expect(odd, WHAT_TO_DO).toEqual([])
    expect(Object.getOwnPropertySymbols(proto), WHAT_TO_DO).toEqual([])
  })

  it('(c) a fresh instance has no own properties (state is in #private fields)', () => {
    expect(Reflect.ownKeys(new CoreQueryClient()), WHAT_TO_DO).toEqual([])
    expect(Reflect.ownKeys(new QueryClient()), 'Pyreon’s QueryClient adds no instance fields either').toEqual([])
  })

  it('(d) every member of the prototype is wrapped on Pyreon’s QueryClient', () => {
    const missing = Object.getOwnPropertyNames(proto).filter((name) => {
      if (name === 'constructor') return false
      const core = Object.getOwnPropertyDescriptor(proto, name)!
      const ours = Object.getOwnPropertyDescriptor(QueryClient.prototype, name)
      if (ours === undefined) return true
      if (core.get !== undefined || core.set !== undefined) return ours.get === core.get || ours.set === core.set

      return ours.value === core.value || typeof ours.value !== 'function'
    })
    expect(missing, WHAT_TO_DO).toEqual([])
  })

  it('the caches a per-request client builds keep the same own-field shape as TanStack’s', () => {
    // The per-request caches are built with TanStack's own constructors; the
    // fields below are what those constructors create (and so are never copied
    // from the user's cache). A new one must be reviewed for sharing.
    expect(Object.keys(new QueryCache()).sort(), WHAT_TO_DO).toEqual(['config', 'listeners', 'subscribe'])
    expect(Object.keys(new MutationCache()).sort(), WHAT_TO_DO).toEqual(['config', 'listeners', 'subscribe'])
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
      expect(inside).toBeInstanceOf(Probe)
      expect(inside.marked).toBe('in-request')
      expect(client.marked, 'the setter did not write the module client').toBeUndefined()
    } finally {
      warn.mockRestore()
    }
  })
})
