/**
 * Coverage-focused tests for computed() WITH setter option ({ get, set }).
 *
 * Covers index.ts lines 200-209 (inside-component setter path) and the
 * outside-component readonly throw branch around line 227.
 */
import { describe, expect, it } from 'vitest'
import { computed, nextTick, reactive, readonly, ref, shallowReadonly } from '../index'
import { createHookRunner, withHookCtx } from './fixtures/hook-runner'

describe('computed() — { get, set } setter inside component', () => {
  it('writes through to underlying ref via setter', () => {
    const count = ref(10)
    withHookCtx(() => {
      const dbl = computed({
        get: () => count.value * 2,
        set: (v: number) => {
          count.value = Math.floor(v / 2)
        },
      })
      expect(dbl.value).toBe(20)
      dbl.value = 100
    })
    expect(count.value).toBe(50)
  })

  it('without a setter it is readonly', () => {
    const dbl = withHookCtx(() => computed(() => 2))

    expect(() => {
      ;(dbl as { value: number }).value = 3
    }).toThrow('computed refs are readonly')
    expect(dbl.value).toBe(2)
  })

  it('hook-indexed: same ref returned across renders', () => {
    const { run, renders } = createHookRunner(() => {
      const x = ref(0)

      return computed({
        get: () => x.value * 2,
        set: (v: number) => {
          x.value = v / 2
        },
      })
    })
    expect(run()).toBe(run())
    expect(renders()).toBe(2)
  })
})

describe('reactive() — proxy traps inside component', () => {
  it.each<[string, (state: { a?: number }) => void, string]>([
    ['delete', (state) => delete state.a, 'undefined'],
    ['set', (state) => (state.a = 99), '99'],
  ])('a %s after the render asks for another one', async (_what, change, expected) => {
    let state!: { a?: number }
    const { run, renders } = createHookRunner(() => {
      state = reactive<{ a?: number }>({ a: 1 })

      return String(state.a)
    })
    expect(run()).toBe('1')
    change(state)
    await nextTick()
    expect(renders()).toBe(2)
    expect(String(state.a)).toBe(expected)
  })
})

describe('readonly() / shallowReadonly() — write throws', () => {
  it('readonly object throws on set', () => {
    const r = readonly({ a: 1 })
    expect(() => {
      ;(r as { a: number }).a = 99
    }).toThrow(/readonly/)
  })

  it('readonly object throws on delete', () => {
    const r = readonly({ a: 1, b: 2 } as { a?: number; b?: number })
    expect(() => {
      // readonly<T>'s deleteProperty trap throws; the cast bypasses the
      // type-level readonly so the runtime trap fires.
      delete (r as { a?: number }).a
    }).toThrow(/readonly/)
  })

  it('shallowReadonly throws on top-level set', () => {
    const r = shallowReadonly({ a: 1 })
    expect(() => {
      ;(r as { a: number }).a = 99
    }).toThrow(/readonly/)
  })
})

describe('computed() — outside component, throws on set without setter', () => {
  it('throws when setting .value on getter-only computed', () => {
    const c = computed(() => 42)
    expect(() => {
      ;(c as { value: number }).value = 99
    }).toThrow('readonly')
  })

  it('accepts writes when set option provided', () => {
    const inner = ref(1)
    const c = computed({
      get: () => inner.value * 10,
      set: (v: number) => {
        inner.value = v / 10
      },
    })
    c.value = 50
    expect(inner.value).toBe(5)
  })
})
