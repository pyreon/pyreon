/**
 * Branch coverage for the written-target registry (#4898) and the
 * second-copy allowance of the singleton sentinel (#4888), through their real
 * entry points: a live `_bind` whose setter reports writes, the frame stack,
 * and both arms of every `NODE_ENV` gate the two changes added (production
 * arms via `vi.stubEnv`, as `branch-coverage-95-floor.test.ts` does).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _rdSetLiveCheck,
  _rdTargetBindings,
  closeWrites,
  dropLast,
  linkLast,
  linkTarget,
  noteWrite,
  openWrites,
} from '../binding-targets'
import { _computedNode, computed } from '../computed'
import { _bind } from '../effect'
import { _rdNoteTarget } from '../reactive-devtools'
import { signal } from '../signal'
import {
  _resetSentinel,
  allowSecondCopyOfRegistered,
  registerSingleton,
} from '../singleton-sentinel'
import { runUntracked } from '../tracking'

const node = () => ({}) as object
const sourcesOf = (target: object) => _rdTargetBindings(target).map((t) => t.sources)

describe('binding-targets — per-write reads inside a combined `_bind`', () => {
  afterEach(() => {
    closeWrites(true)
    dropLast()
    _rdSetLiveCheck(() => true)
  })

  it('splits reads by the node each setter writes; a repeated read and a repeated node merge', () => {
    const a = signal(1, { name: 'a' })
    const b = signal(2, { name: 'b' })
    const first = node()
    const second = node()
    // Reads `a` twice before the first write (duplicate id is collected once),
    // then writes `first` again after reading `b` (merged into its reads), then
    // writes `second` with a fresh read of `a`.
    const dispose = _bind(() => {
      a()
      a()
      _rdNoteTarget(first, 'class')
      b()
      a()
      _rdNoteTarget(first, 'class')
      a()
      _rdNoteTarget(second, 'attr', 'title')
    })
    const ida = (a as unknown as { __pxRdId: number }).__pxRdId
    const idb = (b as unknown as { __pxRdId: number }).__pxRdId
    expect(sourcesOf(first)).toEqual([[ida, idb]])
    expect(sourcesOf(second)).toEqual([[ida]])
    expect(_rdTargetBindings(second)[0]).toMatchObject({ kind: 'attr', key: 'title' })
    dispose()
  })

  it('a computed read for one node and read again for the next is in both nodes’ reads', () => {
    // The graph keeps one edge per source, so the second read adds no edge:
    // the dev read of a computed reports it (`_rdNoteRead`).
    const a = signal(1, { name: 'a' })
    const c = computed(() => a() * 2)
    const first = node()
    const second = node()
    const dispose = _bind(() => {
      c()
      _rdNoteTarget(first, 'class')
      c()
      _rdNoteTarget(second, 'attr', 'title')
    })
    const idc = (_computedNode(c) as unknown as { __pxRdId: number }).__pxRdId
    expect(sourcesOf(first)).toEqual([[idc]])
    expect(sourcesOf(second)).toEqual([[idc]])
    dispose()
  })

  it('a run reading more than 256 sources before a write still names each one (the read list is capped, the edges are not)', () => {
    const many = Array.from({ length: 300 }, (_, i) => signal(i))
    const target = node()
    const dispose = _bind(() => {
      for (const s of many) s()
      _rdNoteTarget(target, 'class')
      _rdNoteTarget(node(), 'class')
    })
    // Every read added an edge, so the edge walk still names all 300.
    expect(sourcesOf(target)[0]).toHaveLength(300)
    dispose()
  })

  it('a write made untracked inside the binding’s run is not its write', () => {
    const a = signal(1)
    const own = node()
    const mounted = node()
    const dispose = _bind(() => {
      a()
      _rdNoteTarget(own, 'class')
      runUntracked(() => _rdNoteTarget(mounted, 'attr', 'data-id'))
    })
    expect(_rdTargetBindings(own)).toHaveLength(1)
    expect(_rdTargetBindings(mounted)).toEqual([])
    dispose()
  })

  it('an untracked frame writing one node twice keeps no per-write reads', () => {
    const one = node()
    const two = node()
    openWrites(null)
    noteWrite(one, 'class', undefined)
    noteWrite(two, 'style', undefined)
    noteWrite(one, 'class', undefined)
    closeWrites(true)
    linkLast(11)
    expect(_rdTargetBindings(one)).toEqual([{ binding: 11, sources: null, kind: 'class' }])
  })

  it('reports explicit sources as a copy', () => {
    const target = node()
    const sources = [3, 4]
    linkTarget(target, 21, sources)
    const [link] = _rdTargetBindings(target)
    expect(link!.sources).toEqual([3, 4])
    expect(link!.sources).not.toBe(sources)
  })

  it('reads nothing in production', () => {
    const target = node()
    linkTarget(target, 31, null)
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(_rdTargetBindings(target)).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
    expect(_rdTargetBindings(target)).toHaveLength(1)
  })
})

describe('_bind in NODE_ENV=production — devtools-gate false arms', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'production'))
  afterEach(() => vi.unstubAllEnvs())

  it('binds, re-runs and disposes without the label frame or the graph', () => {
    const a = signal(1)
    const seen: number[] = []
    const dispose = _bind(() => {
      seen.push(a())
    })
    a.set(2)
    expect(seen).toEqual([1, 2])
    dispose()
    a.set(3)
    expect(seen).toEqual([1, 2])
  })
})

describe('tracking — the dev-only tracking-frame install', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('a production evaluation of the module skips it and still tracks', async () => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'production')
    const fresh = await import('../graph')
    expect(fresh._t.e).toBeNull()
    expect(fresh.runUntracked(() => 7)).toBe(7)
  })
})

describe('singleton sentinel — second-copy allowance arms', () => {
  const LIB = 'file:///workspace/zero-content/lib/index.js'
  const SRC = 'file:///workspace/zero-content/src/index.ts'
  const COPY = 'file:///workspace/node_modules/@pyreon/zero-content/lib/index.js'

  beforeEach(() => _resetSentinel())
  afterEach(() => {
    _resetSentinel()
    vi.unstubAllEnvs()
  })

  it('a second call keeps the slot a package already used (idempotent)', () => {
    registerSingleton('@pyreon/zero-content', '1.0.0', LIB)
    allowSecondCopyOfRegistered()
    registerSingleton('@pyreon/zero-content', '1.0.0', SRC)
    allowSecondCopyOfRegistered()
    expect(() => registerSingleton('@pyreon/zero-content', '1.0.0', SRC)).not.toThrow()
    expect(() => registerSingleton('@pyreon/zero-content', '1.0.0', COPY)).toThrow(/Multiple instances/)
  })

  it('rebind re-arms a used slot for the next new location (a new bundle per build)', () => {
    const NEXT = 'file:///workspace/dist/.zero-ssg-server/assets/page-2.mjs'
    registerSingleton('@pyreon/zero-content', '1.0.0', LIB)
    allowSecondCopyOfRegistered()
    registerSingleton('@pyreon/zero-content', '1.0.0', SRC)
    allowSecondCopyOfRegistered({ rebind: true })
    expect(() => registerSingleton('@pyreon/zero-content', '1.0.0', NEXT)).not.toThrow()
    expect(() => registerSingleton('@pyreon/zero-content', '1.0.0', COPY)).toThrow(/Multiple instances/)
  })

  it('production honours the allowance (a `vite build` runs with NODE_ENV=production) and a third copy keeps the compact message', () => {
    registerSingleton('@pyreon/zero-content', '1.0.0', LIB)
    allowSecondCopyOfRegistered()
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => registerSingleton('@pyreon/zero-content', '1.0.0', SRC)).not.toThrow()
    let message = ''
    try {
      registerSingleton('@pyreon/zero-content', '1.0.0', COPY)
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toMatch(/^\[Pyreon\] Multiple instances of @pyreon\/zero-content detected/)
    expect(message).not.toContain('Likely causes')
  })

  it('production gives a package registered after the allowance no second copy', () => {
    allowSecondCopyOfRegistered()
    vi.stubEnv('NODE_ENV', 'production')
    registerSingleton('@pyreon/core', '1.0.0', LIB)
    expect(() => registerSingleton('@pyreon/core', '1.0.0', SRC)).toThrow(/Multiple instances of @pyreon\/core/)
  })
})
