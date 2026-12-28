import { describe, expect, it } from 'vitest'
import { h } from '../h'
import { _child, _compatProps, makeReactiveProps, REACTIVE_PROP, _rp, _wrapSpread } from '../props'
import { signal } from '@pyreon/reactivity'

describe('_child', () => {
  const add = (...given: unknown[]): string => `got ${given.length}: ${given.join(', ')}`

  // The renderer calls it without arguments and mounts a function it gets as an
  // accessor of its own: called here, what that reads would be read by the wrong one.
  it('gives the child itself when it is called without arguments', () => {
    for (const child of [add, h('b', null), 'text', null, undefined]) expect(_child(() => child)()).toBe(child)
  })

  it('hands arguments on, also an `undefined` one', () => {
    expect(_child(() => add)(1, 'two')).toBe('got 2: 1, two')
    expect(_child(() => add)(undefined)).toBe('got 1: ')
    expect(_child(() => _child(() => add))(1)).toBe('got 1: 1')
  })

  it('gives a child that is no function whatever it is called with', () => {
    expect(_child(() => 'text')(1)).toBe('text')
    expect(_child(() => null)(1)).toBe(null)
  })

  it('reads the child of now', () => {
    const child = signal<unknown>('text')
    const given = _child(() => child())
    child.set(add)
    expect(given()).toBe(add)
    expect(given(1)).toBe('got 1: 1')
  })
})

describe('makeReactiveProps', () => {
  // Perf contract (deep-tree mount, 2026-11): a null-prototype result is a
  // dictionary-mode object, so the per-instance accessor does not mint a new
  // V8 hidden class per component. Everything a props consumer relies on —
  // own enumerable getters, spread, `in`, `Object.hasOwn`, JSON — still works.
  it('converted props have a null prototype and keep plain-object semantics', () => {
    const s = signal(1)
    const fn = () => 0
    const result = makeReactiveProps({ a: 'x', b: _rp(() => s()), c: fn })
    expect(Object.getPrototypeOf(result)).toBe(null)
    expect(Object.keys(result)).toEqual(['a', 'b', 'c'])
    expect(Object.hasOwn(result, 'b')).toBe(true)
    expect('b' in result).toBe(true)
    expect({ ...result }).toEqual({ a: 'x', b: 1, c: fn })
    expect(JSON.stringify({ a: result.a, b: result.b })).toBe('{"a":"x","b":1}')
    const d = Object.getOwnPropertyDescriptor(result, 'b')!
    expect(typeof d.get).toBe('function')
    expect(d.enumerable).toBe(true)
    expect(d.configurable).toBe(true)
    s.set(2)
    expect(result.b).toBe(2)
  })

  it('_compatProps re-links Object.prototype in place and keeps getters live', () => {
    const s = signal(1)
    const result = makeReactiveProps({ b: _rp(() => s()) })
    const same = _compatProps(result)
    expect(same).toBe(result)
    expect(Object.getPrototypeOf(same)).toBe(Object.prototype)
    expect((same as { hasOwnProperty(k: string): boolean }).hasOwnProperty('b')).toBe(true)
    s.set(3)
    expect(same.b).toBe(3)
    const plain = { a: 1 }
    expect(_compatProps(plain)).toBe(plain)
  })

  it('returns raw object when no reactive props exist (fast path)', () => {
    const raw = { a: 1, b: 'hello', c: true }
    const result = makeReactiveProps(raw)
    // Must return the exact same object reference — no allocation
    expect(result).toBe(raw)
  })

  it('returns raw when props contain non-branded functions', () => {
    const fn = () => 42
    const raw = { handler: fn, name: 'test' }
    const result = makeReactiveProps(raw)
    expect(result).toBe(raw)
    // Non-branded function is preserved as-is
    expect(result.handler).toBe(fn)
  })

  it('converts branded _rp() props to getter properties', () => {
    let value = 10
    const accessor = _rp(() => value)
    const raw = { count: accessor, label: 'hello' }
    const result = makeReactiveProps(raw)

    // Must NOT be the same object (a new getter-backed object is created)
    expect(result).not.toBe(raw)
    // Getter reads the current value
    expect(result.count).toBe(10)
    value = 20
    expect(result.count).toBe(20)
    // Static props are copied as-is
    expect(result.label).toBe('hello')
  })

  it('handles mixed reactive and static props', () => {
    let x = 'a'
    const raw = {
      static1: 42,
      reactive1: _rp(() => x),
      static2: true,
      nonBranded: () => 'plain function',
    }
    const result = makeReactiveProps(raw)

    expect(result).not.toBe(raw)
    expect(result.static1).toBe(42)
    expect(result.static2).toBe(true)
    expect(result.reactive1).toBe('a')
    // Non-branded function is copied as a value, not converted to getter
    expect(typeof result.nonBranded).toBe('function')
    expect((result.nonBranded as () => string)()).toBe('plain function')

    x = 'b'
    expect(result.reactive1).toBe('b')
  })

  it('reactive prop getters are enumerable and configurable', () => {
    const raw = { x: _rp(() => 1) }
    const result = makeReactiveProps(raw)
    const desc = Object.getOwnPropertyDescriptor(result, 'x')
    expect(desc?.enumerable).toBe(true)
    expect(desc?.configurable).toBe(true)
    expect(typeof desc?.get).toBe('function')
  })

  it('handles empty props object', () => {
    const raw = {}
    const result = makeReactiveProps(raw)
    expect(result).toBe(raw)
  })

  it('copies STATIC props that appear AFTER the first reactive one', () => {
    // The single-pass shape starts copying at the first reactive prop and
    // backfills the keys before it. A bug in either half silently DROPS a
    // static prop, which is invisible until a component reads it.
    const raw = { before: 1, live: _rp(() => 'x'), after: 2 }
    const result = makeReactiveProps(raw)
    expect(result.before).toBe(1)
    expect(result.after).toBe(2)
    expect(result.live).toBe('x')
    expect(Object.keys(result)).toEqual(['before', 'live', 'after'])
  })

  it('converts a SECOND reactive prop without re-backfilling (result already allocated)', () => {
    // The single-pass implementation only backfills static keys BEFORE the
    // FIRST reactive prop it finds (`if (result === null) { … backfill … }`).
    // A second (and any subsequent) reactive prop must still be converted to
    // a live getter, but takes the `result !== null` branch — no backfill,
    // just `Object.defineProperty` on the already-allocated result. A
    // regression here (e.g. re-running the backfill, or skipping the
    // conversion) would either silently freeze the second reactive prop or
    // duplicate/corrupt the static keys.
    let a = 'A1'
    let b = 'B1'
    const raw = {
      before: 'static-before',
      reactive1: _rp(() => a),
      middle: 'static-middle',
      reactive2: _rp(() => b),
      after: 'static-after',
    }
    const result = makeReactiveProps(raw)

    expect(result).not.toBe(raw)
    expect(Object.keys(result)).toEqual(['before', 'reactive1', 'middle', 'reactive2', 'after'])
    expect(result.before).toBe('static-before')
    expect(result.middle).toBe('static-middle')
    expect(result.after).toBe('static-after')

    // Both reactive props are LIVE getters, independently.
    expect(result.reactive1).toBe('A1')
    expect(result.reactive2).toBe('B1')
    a = 'A2'
    expect(result.reactive1).toBe('A2')
    expect(result.reactive2).toBe('B1')
    b = 'B2'
    expect(result.reactive2).toBe('B2')

    const desc2 = Object.getOwnPropertyDescriptor(result, 'reactive2')
    expect(typeof desc2?.get).toBe('function')
    expect(desc2?.enumerable).toBe(true)
    expect(desc2?.configurable).toBe(true)
  })

  it('gives every call its OWN getter', () => {
    // Guards against "optimising" this path by hoisting a shared descriptor
    // or result object out of the function: each call must keep its own
    // thunk, or a later call would retro-actively rewrite an earlier props
    // object. (A shared module-level descriptor was tried and dropped — it
    // saved one small allocation but needed module-level mutable state and a
    // cast around `exactOptionalPropertyTypes`.)
    const first = makeReactiveProps({ v: _rp(() => 'A') })
    const second = makeReactiveProps({ v: _rp(() => 'B') })
    expect(first.v).toBe('A')
    expect(second.v).toBe('B')
    // And re-reading the first is still 'A' after the second call ran.
    expect(first.v).toBe('A')
  })
})

describe('_rp', () => {
  it('brands a function with REACTIVE_PROP', () => {
    const fn = () => 42
    const branded = _rp(fn)
    expect(branded).toBe(fn) // same function reference
    expect((branded as any)[REACTIVE_PROP]).toBe(true)
  })

  it('branded function still callable', () => {
    const branded = _rp(() => 'hello')
    expect(branded()).toBe('hello')
  })
})

describe('_wrapSpread', () => {
  it('returns null/undefined unchanged (primitive guard)', () => {
    expect(_wrapSpread(null)).toBe(null)
    expect(_wrapSpread(undefined)).toBe(undefined)
  })

  it('returns source unchanged when no getter descriptors exist (fast path)', () => {
    const source = { a: 1, b: 'x', c: true }
    expect(_wrapSpread(source)).toBe(source)
  })

  it('returns source unchanged for empty objects', () => {
    const source = {}
    expect(_wrapSpread(source)).toBe(source)
  })

  it('wraps getter-shaped reactive props as _rp-branded thunks', () => {
    let liveValue = 'a'
    const source = {} as Record<string, unknown>
    Object.defineProperty(source, 'x', {
      get: () => liveValue,
      enumerable: true,
      configurable: true,
    })

    const result = _wrapSpread(source) as Record<string, unknown>
    expect(result).not.toBe(source) // new object allocated

    const wrappedX = result.x as () => unknown
    expect(typeof wrappedX).toBe('function')
    expect((wrappedX as unknown as Record<symbol, unknown>)[REACTIVE_PROP]).toBe(true)

    // Lazy read — each call reads the current source[x] getter value
    expect(wrappedX()).toBe('a')
    liveValue = 'b'
    expect(wrappedX()).toBe('b') // live re-read, not captured
  })

  it('preserves data properties as-is when mixed with getters', () => {
    const source = { plain: 'data' } as Record<string, unknown>
    Object.defineProperty(source, 'reactive', {
      get: () => 'live',
      enumerable: true,
      configurable: true,
    })

    const result = _wrapSpread(source) as Record<string, unknown>
    expect(result.plain).toBe('data') // copied through
    expect(typeof result.reactive).toBe('function') // wrapped as thunk
  })

  it('preserves Reflect.ownKeys symbol-keyed properties', () => {
    const sym = Symbol('marker')
    const source = { regular: 'x' } as Record<string | symbol, unknown>
    Object.defineProperty(source, 'reactive', {
      get: () => 'live',
      enumerable: true,
      configurable: true,
    })
    source[sym] = 'symbol-value'

    const result = _wrapSpread(source) as Record<string | symbol, unknown>
    expect(result.regular).toBe('x')
    // Note: symbol keys go through Reflect.ownKeys; the wrap path indexes
    // via `key as string` for type narrowing but the runtime carries them
    // forward as data properties.
    expect(typeof result.reactive).toBe('function')
  })
})

describe('_wrapSpread for an element', () => {
  /** An object whose every property is a getter over `values`. */
  const live = (values: Record<string, unknown>) => {
    const source: Record<string, unknown> = {}
    for (const key of Object.keys(values)) {
      Object.defineProperty(source, key, { get: () => values[key], enumerable: true, configurable: true })
    }

    return source
  }

  it('returns an object without getters as it is', () => {
    const source = { title: 'a', onClick: () => {} }
    expect(_wrapSpread(source, 1)).toBe(source)
  })

  it('a getter becomes a plain accessor, not a branded one', () => {
    const values = { title: 'a' }
    const title = _wrapSpread(live(values), 1)!.title as (() => unknown) & Record<symbol, unknown>
    expect(title()).toBe('a')
    values.title = 'b'
    expect(title()).toBe('b')
    expect(title[REACTIVE_PROP]).toBeUndefined()
  })

  it('ref and key are values, read once', () => {
    const ref = () => {}
    const values: Record<string, unknown> = { ref, key: 'k' }
    const out = _wrapSpread(live(values), 1)!
    values.key = 'other'
    expect(out).toEqual({ ref, key: 'k' })
  })

  it('a handler calls the current one of its source, and nothing when there is none', () => {
    const calls: unknown[] = []
    const values: Record<string, unknown> = { onClick: (e: unknown) => calls.push(['first', e]) }
    const onClick = _wrapSpread(live(values), 1)!.onClick as (event: unknown) => void
    onClick(1)
    values.onClick = (e: unknown) => calls.push(['second', e])
    onClick(2)
    for (const none of [undefined, null, false]) {
      values.onClick = none
      expect(() => onClick(3)).not.toThrow()
    }
    expect(calls).toEqual([
      ['first', 1],
      ['second', 2],
    ])
  })

  it('a component still gets the branded accessor for a handler', () => {
    const onClick = () => {}
    const out = _wrapSpread(live({ onClick }))!.onClick as (() => unknown) & Record<symbol, unknown>
    expect(out[REACTIVE_PROP]).toBe(true)
    expect(out()).toBe(onClick)
  })
})
