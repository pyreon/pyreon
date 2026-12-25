import { vi } from 'vitest'
import { Fragment, h } from '../h'
import { Match, MatchSymbol, Show, Switch } from '../show'
import type { VNodeChild } from '../types'

describe('Show', () => {
  test('returns a reactive getter (function)', () => {
    const result = Show({ when: () => true, children: 'visible' })
    expect(typeof result).toBe('function')
  })

  test('getter returns children when condition is truthy', () => {
    const getter = Show({ when: () => true, children: 'visible' }) as unknown as () => VNodeChild
    expect(getter()).toBe('visible')
  })

  test('getter returns null when condition is falsy and no fallback', () => {
    const getter = Show({ when: () => false, children: 'hidden' }) as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('getter returns fallback when condition is falsy', () => {
    const fb = h('span', null, 'fallback')
    const getter = Show({
      when: () => false,
      fallback: fb,
      children: 'main',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe(fb)
  })

  test('reacts to condition changes', () => {
    let flag = true
    const getter = Show({
      when: () => flag,
      children: 'yes',
      fallback: 'no',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('yes')
    flag = false
    expect(getter()).toBe('no')
    flag = true
    expect(getter()).toBe('yes')
  })

  test('returns null for undefined children when truthy', () => {
    const getter = Show({ when: () => true }) as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('returns null for undefined fallback when falsy', () => {
    const getter = Show({ when: () => false, children: 'x' }) as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('VNode children are preserved as-is', () => {
    const child = h('div', null, 'content')
    const getter = Show({ when: () => true, children: child }) as unknown as () => VNodeChild
    expect(getter()).toBe(child)
  })

  test('truthiness: non-empty string', () => {
    const getter = Show({
      when: () => 'truthy-string',
      children: 'shown',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('shown')
  })

  test('truthiness: 0 is falsy', () => {
    const getter = Show({
      when: () => 0,
      children: 'shown',
      fallback: 'hidden',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('hidden')
  })

  test('truthiness: empty string is falsy', () => {
    const getter = Show({
      when: () => '',
      children: 'shown',
      fallback: 'hidden',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('hidden')
  })

  test('truthiness: null is falsy', () => {
    const getter = Show({
      when: () => null,
      children: 'shown',
      fallback: 'hidden',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('hidden')
  })

  test('truthiness: object is truthy', () => {
    const getter = Show({
      when: () => ({ a: 1 }),
      children: 'shown',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('shown')
  })

  // Value-or-accessor normalization. Previously `when` was strictly an
  // accessor; passing a value crashed with "props.when is not a function".
  // The compiler's signal auto-call rewrites bare `when={mySignal}` to
  // `when={mySignal()}` at the prop site, producing a value — so the
  // framework now accepts both shapes defensively.
  test('accepts boolean value (true)', () => {
    const getter = Show({ when: true, children: 'shown' }) as unknown as () => VNodeChild
    expect(getter()).toBe('shown')
  })

  test('accepts boolean value (false)', () => {
    const getter = Show({
      when: false,
      children: 'shown',
      fallback: 'hidden',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('hidden')
  })

  test('accepts truthy value (string)', () => {
    const getter = Show({ when: 'yes', children: 'shown' }) as unknown as () => VNodeChild
    expect(getter()).toBe('shown')
  })

  test('accepts falsy value (0)', () => {
    const getter = Show({
      when: 0,
      children: 'shown',
      fallback: 'hidden',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('hidden')
  })

  test('accepts undefined as falsy', () => {
    const getter = Show({
      when: undefined as unknown as boolean,
      children: 'shown',
      fallback: 'hidden',
    }) as unknown as () => VNodeChild
    expect(getter()).toBe('hidden')
  })

  test('accessor and value forms produce identical behavior', () => {
    const valueGetter = Show({ when: true, children: 'x' }) as unknown as () => VNodeChild
    const accessorGetter = Show({ when: () => true, children: 'x' }) as unknown as () => VNodeChild
    expect(valueGetter()).toBe(accessorGetter())
  })
})

describe('Match', () => {
  test('returns null (marker-only component)', () => {
    const result = Match({ when: () => true, children: 'content' })
    expect(result).toBeNull()
  })

  test('MatchSymbol is a unique symbol', () => {
    expect(typeof MatchSymbol).toBe('symbol')
    expect(MatchSymbol.toString()).toContain('pyreon.Match')
  })
})

describe('Switch', () => {
  test('renders first truthy Match branch', () => {
    const result = Switch({
      children: [
        h(Match, { when: () => false }, 'first'),
        h(Match, { when: () => true }, 'second'),
        h(Match, { when: () => true }, 'third'),
      ],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('second')
  })

  test('renders fallback when no match', () => {
    const fb = h('p', null, '404')
    const result = Switch({
      fallback: fb,
      children: [h(Match, { when: () => false }, 'a'), h(Match, { when: () => false }, 'b')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe(fb)
  })

  test('returns null when no match and no fallback', () => {
    const result = Switch({
      children: [h(Match, { when: () => false }, 'a')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('handles single child (not array)', () => {
    const result = Switch({
      children: h(Match, { when: () => true }, 'only'),
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('only')
  })

  test('handles no children', () => {
    const result = Switch({})
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('handles null/undefined children', () => {
    const result = Switch({ children: null as unknown as VNodeChild })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('skips non-Match VNode children', () => {
    const result = Switch({
      fallback: 'default',
      children: [h('div', null, 'not-a-match'), h(Match, { when: () => true }, 'found')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('found')
  })

  test('skips non-object children (strings, null)', () => {
    const result = Switch({
      fallback: 'default',
      children: [
        null as unknown as VNodeChild,
        'string-child' as unknown as VNodeChild,
        h(Match, { when: () => true }, 'found'),
      ],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('found')
  })

  test('reacts to condition changes', () => {
    let a = false
    let b = false
    const result = Switch({
      fallback: 'none',
      children: [h(Match, { when: () => a }, 'A'), h(Match, { when: () => b }, 'B')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('none')
    b = true
    expect(getter()).toBe('B')
    a = true
    expect(getter()).toBe('A') // first match wins
    b = false
    expect(getter()).toBe('A')
    a = false
    expect(getter()).toBe('none')
  })

  test('Match with multiple children returns array', () => {
    const result = Switch({
      children: [h(Match, { when: () => true }, 'child1', 'child2')],
    })
    const getter = result as unknown as () => VNodeChild
    const value = getter()
    expect(Array.isArray(value)).toBe(true)
    expect(value).toEqual(['child1', 'child2'])
  })

  test('Match with zero vnode.children falls back to props.children', () => {
    const matchVNode = h(Match, { when: () => true, children: 'from-props' })
    const result = Switch({ children: [matchVNode] })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('from-props')
  })

  test('Match with zero vnode.children AND no props.children resolves to null', () => {
    // Covers the `?? null` fallback when there is nothing to fall back TO —
    // a Match branch with no vnode children (`h(Match, { when: ... })`, no
    // further args) and no `children` prop set at all.
    const matchVNode = h(Match, { when: () => true } as never)
    const result = Switch({ children: [matchVNode] })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBeNull()
  })

  test('Match with single vnode.children returns it directly (not array)', () => {
    const result = Switch({
      children: [h(Match, { when: () => true }, 'single')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('single')
  })

  // Match `when` accepts value or accessor — same defensive normalization as Show.
  test('Match accepts boolean value', () => {
    const result = Switch({
      fallback: 'none',
      children: [h(Match, { when: true }, 'matched')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('matched')
  })

  test('Match with all-false boolean values renders fallback', () => {
    const result = Switch({
      fallback: 'none',
      children: [h(Match, { when: false }, 'a'), h(Match, { when: false }, 'b')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('none')
  })

  test('Match mixes value and accessor branches in same Switch', () => {
    const result = Switch({
      fallback: 'none',
      children: [h(Match, { when: false }, 'a'), h(Match, { when: () => true }, 'b')],
    })
    const getter = result as unknown as () => VNodeChild
    expect(getter()).toBe('b')
  })

  describe('a <Match> that is no direct child', () => {
    const when = (is: boolean, text: string) => h(Match, { when: () => is }, text)
    const shown = (...children: VNodeChild[]) =>
      (Switch({ fallback: 'none', children }) as unknown as () => VNodeChild)()

    test.each<[string, VNodeChild[]]>([
      ['a list', [[when(false, 'a'), when(true, 'b')]]],
      ['a list in a list', [[[when(false, 'a')], [when(true, 'b')]]]],
      ['a fragment', [h(Fragment, null, when(false, 'a'), when(true, 'b'))]],
      ['a fragment with one child', [h(Fragment, null, when(true, 'b'))]],
      ['a fragment whose children are a prop', [h(Fragment, { children: [when(false, 'a'), when(true, 'b')] })]],
      ['an accessor of a list', [() => [when(false, 'a'), when(true, 'b')]]],
      ['an accessor in a fragment in an accessor', [() => h(Fragment, null, () => when(true, 'b'))]],
    ])('is found in %s', (_, children) => {
      expect(shown(...children)).toBe('b')
    })

    test('the first one in document order wins, wherever it stands', () => {
      expect(shown([when(true, 'list')], when(true, 'direct'))).toBe('list')
      expect(shown(when(true, 'direct'), [when(true, 'list')])).toBe('direct')
      expect(shown(when(false, 'direct'), h(Fragment, null, [when(true, 'nested')], when(true, 'fragment')))).toBe('nested')
    })

    test('nothing after the one that applies is asked', () => {
      const later = vi.fn(() => true)
      const accessor = vi.fn(() => h(Match, { when: later }, 'later'))
      expect(shown([when(true, 'first'), h(Match, { when: later }, 'later')], accessor)).toBe('first')
      expect(later).not.toHaveBeenCalled()
      expect(accessor).not.toHaveBeenCalled()
    })

    test('none applies: the fallback, without a warning', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(shown([when(false, 'a')], h(Fragment, null), null, false, 'text', () => [])).toBe('none')
      expect(warn).not.toHaveBeenCalled()
      warn.mockRestore()
    })

    test('a component or an element around it is named once, when no other one applies', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const Role = () => when(true, 'admin')
      const getter = Switch({ fallback: 'none', children: h(Role, null) }) as unknown as () => VNodeChild
      expect([getter(), getter()]).toEqual(['none', 'none'])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toMatch(/^\[Pyreon\] <Switch> found no <Match> that applies, and it does not look into <Role>\./)
      expect(shown(h('div', null, when(true, 'a')))).toBe('none')
      expect(warn.mock.calls[1]![0]).toContain('look into <div>')
      expect(shown(h(Role, null), when(true, 'b'))).toBe('b')
      expect(warn).toHaveBeenCalledTimes(2)
      expect(shown(h((() => () => when(true, 'a'))(), null))).toBe('none')
      expect(warn.mock.calls[2]![0]).toContain('look into <Component>')
      warn.mockRestore()
    })

    test('in production the fallback is shown without a warning', () => {
      vi.stubEnv('NODE_ENV', 'production')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        expect(shown(h('div', null, when(true, 'a')))).toBe('none')
        expect(shown(h('div', null), when(true, 'b'))).toBe('b')
        expect(warn).not.toHaveBeenCalled()
      } finally {
        warn.mockRestore()
        vi.unstubAllEnvs()
      }
    })
  })
})
