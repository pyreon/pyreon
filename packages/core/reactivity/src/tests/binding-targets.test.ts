/**
 * The written-target registry's frame stack (#4446): what each label frame
 * wrote is linked to the binding that registers after it, nested frames keep
 * their own writes, and the stack's cleanup contract holds (LIFO pop, the last
 * closed frame dropped when the next opens, truncation at the outermost close,
 * a per-frame cap).
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  _rdSetLiveCheck,
  linkTarget,
  _rdTargetBindings,
  closeWrites,
  dropLast,
  linkLast,
  noteWrite,
  openWrites,
} from '../binding-targets'

const ids = (target: object) => _rdTargetBindings(target).map((t) => t.binding)

describe('binding-targets — frame stack', () => {
  afterEach(() => {
    // Leave no frame open for the next case.
    closeWrites(true)
    dropLast()
    _rdSetLiveCheck(() => true)
  })

  it('a nested frame links its own writes; the outer frame keeps its own', () => {
    _rdSetLiveCheck(() => true)
    const outer = {}
    const inner = {}
    openWrites(null)
    noteWrite(outer, 'class', undefined)
    openWrites(null)
    noteWrite(inner, 'attr', 'title')
    closeWrites(false)
    linkLast(2)
    closeWrites(true)
    linkLast(1)
    expect(ids(inner)).toEqual([2])
    expect(ids(outer)).toEqual([1])
  })

  it('a registration links only the frame that just closed, not a dead binding before it', () => {
    const el = {}
    openWrites(null)
    noteWrite(el, 'class', undefined)
    closeWrites(true)
    // No registration (a dead binding); the next binding's frame wrote nothing.
    openWrites(null)
    closeWrites(true)
    linkLast(7)
    expect(ids(el)).toEqual([])
  })

  it('outside any frame a write records nothing; the outermost close truncates a frame left open', () => {
    const el = {}
    noteWrite(el, 'class', undefined)
    // A throwing first run leaves its frame open...
    openWrites(null)
    openWrites(null)
    // ...and the outermost close still empties the stack: no frame is left to
    // collect a later write, so a further close has nothing to hand on.
    closeWrites(true)
    noteWrite(el, 'class', undefined)
    closeWrites(true)
    linkLast(3)
    expect(ids(el)).toEqual([])
  })

  it('records at most 64 nodes per frame', () => {
    const els = Array.from({ length: 100 }, () => ({}))
    openWrites(null)
    for (const el of els) noteWrite(el, 'attr', 'x')
    closeWrites(true)
    linkLast(9)
    expect(els.filter((el) => ids(el).length > 0)).toHaveLength(64)
  })

  it('drops links whose binding is gone', () => {
    const el = {}
    let live = true
    _rdSetLiveCheck(() => live)
    openWrites(null)
    noteWrite(el, 'class', undefined)
    closeWrites(true)
    linkLast(4)
    expect(ids(el)).toEqual([4])
    live = false
    expect(ids(el)).toEqual([])
  })

  it('links many live bindings on one shared parent in linear work', () => {
    // A list parent labelled by every row's binding: linking stays O(1)
    // amortised (keyed by binding id, dead links swept only when the record
    // has doubled), counted in liveness checks rather than wall-clock time.
    let checks = 0
    _rdSetLiveCheck(() => {
      checks++
      return true
    })
    const parent = {}
    const n = 5000
    for (let id = 1; id <= n; id++) linkTarget(parent, id, null)
    linkTarget(parent, 1, null) // a repeat link is a no-op
    expect(checks).toBeLessThan(2 * n)
    expect(ids(parent)).toHaveLength(n)
    expect(ids(parent).slice(0, 3)).toEqual([1, 2, 3])
  })
})
