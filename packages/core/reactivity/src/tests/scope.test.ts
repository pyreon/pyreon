import { effect } from '../effect'
import {
  EffectScope,
  effectScope,
  getContextOwner,
  getCurrentScope,
  runWithContextOwner,
  setContextOwner,
  setCurrentScope,
} from '../scope'
import { signal } from '../signal'

describe('effectScope', () => {
  test('creates an EffectScope instance', () => {
    const scope = effectScope()
    expect(scope).toBeInstanceOf(EffectScope)
  })

  test('getCurrentScope returns null by default', () => {
    expect(getCurrentScope()).toBeNull()
  })

  test('setCurrentScope sets and clears the current scope', () => {
    const scope = effectScope()
    setCurrentScope(scope)
    expect(getCurrentScope()).toBe(scope)
    setCurrentScope(null)
    expect(getCurrentScope()).toBeNull()
  })

  test('effects created within a scope are disposed on stop', () => {
    const scope = effectScope()
    setCurrentScope(scope)

    const s = signal(0)
    let count = 0
    effect(() => {
      s()
      count++
    })

    setCurrentScope(null)

    expect(count).toBe(1)
    s.set(1)
    expect(count).toBe(2)

    scope.dispose()
    s.set(2)
    expect(count).toBe(2) // effect disposed, no re-run
  })

  test('stop is idempotent — second call does nothing', () => {
    const scope = effectScope()
    setCurrentScope(scope)

    const s = signal(0)
    let count = 0
    effect(() => {
      s()
      count++
    })

    setCurrentScope(null)
    scope.dispose()
    scope.dispose() // should not throw
    s.set(1)
    expect(count).toBe(1)
  })

  test('add is ignored after scope is stopped', () => {
    const scope = effectScope()
    scope.dispose()
    // Should not throw — add is silently ignored on a stopped scope
    expect(() => scope.add({ dispose() {} })).not.toThrow()
  })

  test('runInScope temporarily re-activates the scope', () => {
    const scope = effectScope()
    setCurrentScope(null)

    const s = signal(0)
    let count = 0

    scope.runInScope(() => {
      effect(() => {
        s()
        count++
      })
    })

    expect(getCurrentScope()).toBeNull() // restored
    expect(count).toBe(1)
    s.set(1)
    expect(count).toBe(2)

    scope.dispose()
    s.set(2)
    expect(count).toBe(2) // disposed via scope
  })

  test('runInScope restores previous scope even on error', () => {
    const scope = effectScope()
    const prevScope = effectScope()
    setCurrentScope(prevScope)

    try {
      scope.runInScope(() => {
        expect(getCurrentScope()).toBe(scope)
        throw new Error('test')
      })
    } catch {
      // expected
    }

    expect(getCurrentScope()).toBe(prevScope)
    setCurrentScope(null)
  })

  test("runInScope returns the function's return value", () => {
    const scope = effectScope()
    const result = scope.runInScope(() => 42)
    expect(result).toBe(42)
  })
})

describe('EffectScope — context ownership', () => {
  it('provideContext + lookupContext on a single scope', () => {
    const s = effectScope()
    const id = Symbol('ctx')
    expect(s.lookupContext(id)).toEqual({ found: false, value: undefined })
    s.provideContext(id, 'v')
    expect(s.lookupContext(id)).toEqual({ found: true, value: 'v' })
  })

  it('lookupContext walks the _parent owner chain (child shadows parent)', () => {
    const a = Symbol('a')
    const b = Symbol('b')
    const parent = effectScope()
    parent.provideContext(a, 'parent-a')
    parent.provideContext(b, 'parent-b')
    const child = effectScope()
    child._parent = parent
    child.provideContext(b, 'child-b') // shadows parent's b
    // child resolves its own b, inherits a from parent
    expect(child.lookupContext(b)).toEqual({ found: true, value: 'child-b' })
    expect(child.lookupContext(a)).toEqual({ found: true, value: 'parent-a' })
    // parent is unaffected by the child
    expect(parent.lookupContext(b)).toEqual({ found: true, value: 'parent-b' })
  })

  it('distinguishes "provided as undefined" from "not provided"', () => {
    const s = effectScope()
    const id = Symbol('ctx')
    s.provideContext(id, undefined)
    expect(s.lookupContext(id)).toEqual({ found: true, value: undefined })
    expect(s.lookupContext(Symbol('other'))).toEqual({ found: false, value: undefined })
  })
})

describe('current context owner', () => {
  it('getContextOwner / setContextOwner round-trip + restore', () => {
    expect(getContextOwner()).toBe(null)
    const s = effectScope()
    const prev = setContextOwner(s)
    expect(prev).toBe(null)
    expect(getContextOwner()).toBe(s)
    setContextOwner(prev)
    expect(getContextOwner()).toBe(null)
  })

  it('runWithContextOwner sets the owner for fn then restores, even on throw', () => {
    const s = effectScope()
    const seen = runWithContextOwner(s, () => getContextOwner())
    expect(seen).toBe(s)
    expect(getContextOwner()).toBe(null)
    // restores on throw
    expect(() =>
      runWithContextOwner(s, () => {
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(getContextOwner()).toBe(null)
  })
})
