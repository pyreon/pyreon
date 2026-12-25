import { describe, expect, it } from 'vitest'
import { buildProps, filterProps } from '../forward'

describe('filterProps', () => {
  describe('preserves reactive (getter-shaped) props', () => {
    // The compiler emits `<X title={sig()} />` as a getter-backed `_rp` prop.
    // A value-copy (`filtered[key] = props[key]`) FIRES that getter at copy
    // time and freezes it to the current value, silently killing reactivity —
    // filterProps must copy the DESCRIPTOR so the live getter survives (same
    // contract as buildProps and what the manifest documents).
    it('keeps an HTML attr as a live getter, not a fired value', () => {
      let reads = 0
      const props: Record<string, unknown> = {}
      Object.defineProperty(props, 'title', {
        get() {
          reads++
          return `v${reads}`
        },
        enumerable: true,
        configurable: true,
      })

      const out = filterProps(props)
      // filterProps must NOT have read the getter while copying.
      expect(reads).toBe(0)
      const d = Object.getOwnPropertyDescriptor(out, 'title')
      expect(typeof d?.get).toBe('function')
      // The getter stays live on the output — each read re-evaluates.
      expect(out.title).toBe('v1')
      expect(out.title).toBe('v2')
    })

    it('preserves a getter on a data-* attribute too', () => {
      let reads = 0
      const props: Record<string, unknown> = {}
      Object.defineProperty(props, 'data-count', {
        get() {
          reads++
          return reads
        },
        enumerable: true,
        configurable: true,
      })
      const out = filterProps(props)
      expect(reads).toBe(0)
      expect(typeof Object.getOwnPropertyDescriptor(out, 'data-count')?.get).toBe('function')
    })
  })

  describe('keeps standard HTML props', () => {
    it('keeps id', () => {
      const result = filterProps({ id: 'test' })
      expect(result.id).toBe('test')
    })

    it('keeps className', () => {
      const result = filterProps({ className: 'foo' })
      expect(result.className).toBe('foo')
    })

    it('keeps the STANDARD `for` attribute (a11y — was dropped, LR-3)', () => {
      // A bare `for` on a styled/rocketstyle <Label> must pass through, or the
      // label↔input association is silently severed. Was missing from the
      // allowlist while the React-compat `htmlFor` was present.
      expect(filterProps({ for: 'field-1' }).for).toBe('field-1')
      expect(filterProps({ htmlFor: 'field-2' }).htmlFor).toBe('field-2')
    })

    it('keeps style', () => {
      const style = { color: 'red' }
      const result = filterProps({ style })
      expect(result.style).toBe(style)
    })

    it('keeps href', () => {
      const result = filterProps({ href: '/path' })
      expect(result.href).toBe('/path')
    })

    it('keeps disabled', () => {
      const result = filterProps({ disabled: true })
      expect(result.disabled).toBe(true)
    })

    it('keeps multiple standard props at once', () => {
      const result = filterProps({
        id: 'main',
        tabIndex: 0,
        role: 'button',
        title: 'Click me',
      })
      expect(result).toEqual({
        id: 'main',
        tabIndex: 0,
        role: 'button',
        title: 'Click me',
      })
    })
  })

  describe('keeps data-* attributes', () => {
    it('keeps data-testid', () => {
      const result = filterProps({ 'data-testid': 'hello' })
      expect(result['data-testid']).toBe('hello')
    })

    it('keeps data-custom', () => {
      const result = filterProps({ 'data-custom': 'value' })
      expect(result['data-custom']).toBe('value')
    })
  })

  describe('keeps aria-* attributes', () => {
    it('keeps aria-label', () => {
      const result = filterProps({ 'aria-label': 'Close' })
      expect(result['aria-label']).toBe('Close')
    })

    it('keeps aria-hidden', () => {
      const result = filterProps({ 'aria-hidden': true })
      expect(result['aria-hidden']).toBe(true)
    })

    it('keeps aria-describedby', () => {
      const result = filterProps({ 'aria-describedby': 'desc' })
      expect(result['aria-describedby']).toBe('desc')
    })
  })

  describe('keeps event handlers', () => {
    it('keeps onClick', () => {
      const fn = () => undefined
      const result = filterProps({ onClick: fn })
      expect(result.onClick).toBe(fn)
    })

    it('keeps onMouseEnter', () => {
      const fn = () => undefined
      const result = filterProps({ onMouseEnter: fn })
      expect(result.onMouseEnter).toBe(fn)
    })

    it('keeps onKeyDown', () => {
      const fn = () => undefined
      const result = filterProps({ onKeyDown: fn })
      expect(result.onKeyDown).toBe(fn)
    })
  })

  describe('strips $-prefixed transient props', () => {
    it('strips $rocketstyle', () => {
      const result = filterProps({ $rocketstyle: { color: 'red' } })
      expect(result).toEqual({})
    })

    it('strips $element', () => {
      const result = filterProps({ $element: 'button' })
      expect(result).toEqual({})
    })

    it('strips $active', () => {
      const result = filterProps({ $active: true })
      expect(result).toEqual({})
    })

    it('strips multiple $-prefixed props while keeping valid ones', () => {
      const result = filterProps({
        $rocketstyle: {},
        $element: 'div',
        id: 'test',
        'data-x': 'y',
      })
      expect(result).toEqual({ id: 'test', 'data-x': 'y' })
    })
  })

  describe('strips as prop', () => {
    it('strips the as prop', () => {
      const result = filterProps({ as: 'button' })
      expect(result).toEqual({})
    })

    it('strips as while keeping other props', () => {
      const result = filterProps({ as: 'section', id: 'main' })
      expect(result).toEqual({ id: 'main' })
    })
  })

  describe('strips unknown props', () => {
    it('strips customProp', () => {
      const result = filterProps({ customProp: 'value' })
      expect(result).toEqual({})
    })

    it('strips myThing', () => {
      const result = filterProps({ myThing: 42 })
      expect(result).toEqual({})
    })

    it('strips camelCase unknown props', () => {
      const result = filterProps({ isActive: true, backgroundColor: 'red' })
      expect(result).toEqual({})
    })

    it('returns empty object for all-unknown props', () => {
      const result = filterProps({
        foo: 1,
        bar: 2,
        baz: 3,
        customThing: 'x',
      })
      expect(result).toEqual({})
    })
  })
})

describe('buildProps', () => {
  describe('className merging', () => {
    it('merges generatedCls with user className', () => {
      const result = buildProps({ className: 'custom' }, 'pyr-abc', true)
      expect(result.class).toBe('pyr-abc custom')
    })

    it('merges generatedCls with user class', () => {
      const result = buildProps({ class: 'custom' }, 'pyr-abc', true)
      expect(result.class).toBe('pyr-abc custom')
    })

    it('uses only generatedCls when no user className', () => {
      const result = buildProps({}, 'pyr-abc', true)
      expect(result.class).toBe('pyr-abc')
    })

    it('uses only user className when generatedCls is empty', () => {
      const result = buildProps({ className: 'custom' }, '', true)
      expect(result.class).toBe('custom')
    })

    it('sets no class when both are empty/missing', () => {
      const result = buildProps({}, '', true)
      expect(result.class).toBeUndefined()
    })

    it.each([true, false])('takes a list, an object and a mix, as a plain element does (isDOM %s)', (isDOM) => {
      const classOf = (value: unknown) => buildProps({ class: value }, 'pyr-abc', isDOM).class
      expect(classOf(['a', false, 'b', null])).toBe('pyr-abc a b')
      expect(classOf({ on: true, off: false })).toBe('pyr-abc on')
      expect(classOf(['a', [{ b: true, c: false }, ['d']], undefined])).toBe('pyr-abc a b d')
      expect(buildProps({ className: ['a', 'b'] }, 'pyr-abc', isDOM).class).toBe('pyr-abc a b')
    })

    it('an empty value adds nothing: no space at the end and no empty class', () => {
      for (const value of [[], [false, null], {}, { off: false }, '', false, true, null]) {
        expect(buildProps({ class: value }, 'pyr-abc', true).class).toBe('pyr-abc')
        expect('class' in buildProps({ class: value }, '', true)).toBe(false)
      }
    })

    it('reads an accessor and a live class in the binding, not when the props are built', () => {
      let reads = 0
      const read = () => {
        reads++

        return ['a', reads > 1 && 'b']
      }
      const live = { enumerable: true, configurable: true, get: read }
      for (const props of [{ class: read }, Object.defineProperty({}, 'class', live), Object.defineProperty({}, 'className', live)]) {
        reads = 0
        const result = buildProps(props, 'pyr-abc', true)
        expect(reads).toBe(0)
        expect(result.class).toBe('pyr-abc a')
        expect(result.class).toBe('pyr-abc a b')
      }
    })

    it('a live class may give an accessor', () => {
      const props = Object.defineProperty({}, 'class', { enumerable: true, get: () => () => ({ on: true }) })
      expect(buildProps(props, 'pyr-abc', true).class).toBe('pyr-abc on')
      expect(buildProps(props, '', true).class).toBe('on')
    })

    it('a live class is read together with the current generated class', () => {
      let generated = 'pyr-one'
      const props = { class: () => 'u' }
      const result = buildProps(props, () => generated, true)
      expect(result.class).toBe('pyr-one u')
      generated = 'pyr-two'
      expect(result.class).toBe('pyr-two u')
    })

    it.each([true, false])('a function as the generated class makes the class live (tag: %s)', (isDOM) => {
      let generated = 'pyr-one'
      const result = buildProps({ class: 'u' }, () => generated, isDOM)
      expect(result.class).toBe('pyr-one u')
      generated = 'pyr-two'
      expect(result.class).toBe('pyr-two u')
      // Handed on to a styled tag inside, it is still live.
      const inner = buildProps(result, 'pyr-in', true)
      expect(inner.class).toBe('pyr-in pyr-two u')
      generated = ''
      expect(inner.class).toBe('pyr-in u')
    })

    it('text stays text', () => {
      const own = Object.getOwnPropertyDescriptor(buildProps({ class: 'u' }, 'pyr-one', false), 'class')
      expect(own?.value).toBe('pyr-one u')
      expect('class' in buildProps({}, '', true)).toBe(false)
    })

    it('with `textClass`, a function as the generated class is a getter only next to a live class', () => {
      const isLive = (props: object) => !!Object.getOwnPropertyDescriptor(buildProps(props, () => 'pyr-one', true, undefined, true), 'class')?.get
      const getter = (key: string) => Object.defineProperty({}, key, { enumerable: true, get: () => 'u' })
      for (const props of [getter('class'), getter('className'), { class: () => 'u' }, { className: () => 'u' }]) expect(isLive(props)).toBe(true)
      for (const props of [{}, { class: 'u' }, { className: 'u' }, { class: ['u'] }, { class: undefined }]) expect(isLive(props)).toBe(false)
    })
  })

  describe('isDOM=false (component target)', () => {
    it('forwards all props except as, className, class, and $-prefixed', () => {
      const result = buildProps(
        {
          as: 'button',
          className: 'user',
          customProp: 'hello',
          $rocketstyle: {},
          $rocketstate: { hover: true },
          'data-x': 'y',
          onClick: () => undefined,
        },
        'pyr-abc',
        false,
      )

      expect(result.customProp).toBe('hello')
      expect(result.$rocketstyle).toBeUndefined()
      expect(result.$rocketstate).toBeUndefined()
      expect(result['data-x']).toBe('y')
      expect(result.onClick).toBeDefined()
      // as and className are not forwarded from rawProps (class is merged separately)
      expect(result.as).toBeUndefined()
      expect(result.class).toBe('pyr-abc user')
    })
  })

  describe('isDOM=true (default filtering)', () => {
    it('filters unknown DOM props', () => {
      const result = buildProps({ customProp: 'hello', unknownThing: 42 }, 'pyr-abc', true)
      expect(result.customProp).toBeUndefined()
      expect(result.unknownThing).toBeUndefined()
      expect(result.class).toBe('pyr-abc')
    })

    it('strips $-prefixed props', () => {
      const result = buildProps({ $rocketstyle: {}, $active: true, id: 'test' }, 'pyr-abc', true)
      expect(result.$rocketstyle).toBeUndefined()
      expect(result.$active).toBeUndefined()
      expect(result.id).toBe('test')
    })

    it('keeps data-* and aria-* attributes', () => {
      const result = buildProps({ 'data-testid': 'btn', 'aria-label': 'Close' }, 'pyr-abc', true)
      expect(result['data-testid']).toBe('btn')
      expect(result['aria-label']).toBe('Close')
    })

    it('keeps standard HTML attributes', () => {
      const result = buildProps({ id: 'main', disabled: true, tabIndex: 0 }, 'pyr-abc', true)
      expect(result.id).toBe('main')
      expect(result.disabled).toBe(true)
      expect(result.tabIndex).toBe(0)
    })

    it('strips as prop', () => {
      const result = buildProps({ as: 'section' }, 'pyr-abc', true)
      expect(result.as).toBeUndefined()
    })
  })

  describe('isDOM=true with customFilter', () => {
    it('uses customFilter to decide which props to forward', () => {
      const customFilter = (prop: string) => prop.startsWith('my')
      const result = buildProps(
        { myProp: 'yes', otherProp: 'no', id: 'skip' },
        'pyr-abc',
        true,
        customFilter,
      )
      expect(result.myProp).toBe('yes')
      expect(result.otherProp).toBeUndefined()
      expect(result.id).toBeUndefined()
    })

    it('customFilter still skips as and className from rawProps', () => {
      const customFilter = () => true
      const result = buildProps(
        { as: 'button', className: 'user', id: 'test' },
        'pyr-abc',
        true,
        customFilter,
      )
      // as is always skipped
      expect(result.as).toBeUndefined()
      // class is merged, not forwarded from rawProps
      expect(result.class).toBe('pyr-abc user')
      expect(result.id).toBe('test')
    })
  })
})
