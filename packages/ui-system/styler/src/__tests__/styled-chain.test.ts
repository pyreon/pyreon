/**
 * `styled(Base)`, where `styled()` made `Base` too: one component with the class
 * of `Base` and one of its own. The colours a browser shows are in the
 * `styled-over-styled` tests, here is what the outer component takes over.
 */
import { type ComponentFn, h, type VNode } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStyleExtraction } from '../cpse-state'
import { sheet } from '../sheet'
import { styled } from '../styled'
import { TestThemeProvider } from './index'

/** The values of `property` in the rules of each generated class, in the order of the classes. */
const values = (className: unknown, property: string): string[] => {
  const { sheet: rules } = query<HTMLStyleElement>(document, 'style[data-pyreon-styler]')
  const written = Array.from(rules?.cssRules ?? [], (rule) => rule as CSSStyleRule)

  return generated(className)
    .flatMap((name) => written.filter((rule) => rule.selectorText === `.${name}`))
    .map((rule) => rule.style.getPropertyValue(property))
    .filter((value) => value !== '')
}

const generated = (className: unknown): string[] => String(className).split(' ').filter((name) => name.startsWith('pyr-'))

const render = (Component: ComponentFn, props: Record<string, unknown> = {}): VNode => Component(props) as VNode

let cleanup: (() => void) | undefined

const mounted = (vnode: VNode): HTMLElement => {
  const root = document.body.appendChild(document.createElement('div'))
  const dispose = mount(vnode, root)
  cleanup = () => {
    dispose()
    root.remove()
  }

  return root.firstElementChild as HTMLElement
}

afterEach(() => {
  cleanup?.()
  cleanup = undefined
  setStyleExtraction(false)
  sheet.clearAll()
})

describe('styled(Base) renders the element of Base', () => {
  it('with the class of `Base` and one of its own', () => {
    const One = styled('button')`top: 1px;`
    const Two = styled(One)`top: 2px;`
    const Three = styled(Two)`top: 3px;`
    const { type, props } = render(Three)
    expect(type).toBe('button')
    expect(values(props.class, 'top')).toEqual(['1px', '2px', '3px'])
    expect((Three as { displayName?: string }).displayName).toBe('styled(styled(styled(button)))')
    const names = generated(props.class)
    expect(names).toHaveLength(3)
    expect([render(One).props.class, render(Two).props.class]).toEqual([names[0], names.slice(0, 2).join(' ')])
  })

  it('and its rule comes after the one of `Base`, for each value of a prop', () => {
    const Base = styled('i')`top: ${(p) => p.$top as string};`
    const Outer = styled(Base)`top: 5px;`
    const { sheet: rules } = query<HTMLStyleElement>(document, 'style[data-pyreon-styler]')
    const classes = ['1px', '2px', '3px'].map(($top) => render(Outer, { $top }).props.class as string)
    const written = Array.from(rules?.cssRules ?? [], (rule) => (rule as CSSStyleRule).selectorText)
    for (const name of classes) {
      const [base, outer] = generated(name).map((one) => written.indexOf(`.${one}`)) as [number, number]
      expect([base >= 0, outer > base]).toEqual([true, true])
    }
    expect(new Set(classes.flatMap(generated)).size).toBe(6)
  })

  it('with the class of Base when it adds no CSS, and the other way round', () => {
    const Base = styled('i')`top: 1px;`
    expect(render(styled(Base)``).props.class).toBe(render(Base).props.class)
    expect(render(styled(styled('i')``)`top: 1px;`).props.class).toBe(render(Base).props.class)
    expect(render(styled(styled('i')``)``).props.class).toBeUndefined()
  })

  it('with another class over each `Base` and in each layer', () => {
    const inner = (layer?: string) => styled('i', layer ? { layer } : {})`top: 1px;`
    const outer = [
      styled(inner())`left: 2px;`,
      styled(inner('elements'))`left: 2px;`,
      styled(inner(), { layer: 'elements' })`left: 2px;`,
      styled(styled('i')`top: 3px;`)`left: 2px;`,
      styled('i')`left: 2px;`,
    ].map((Component) => generated(render(Component).props.class).at(-1))
    expect(new Set(outer).size).toBe(outer.length)
    expect(generated(render(styled(inner('elements'))`left: 2px;`).props.class)[1]).toBe(outer[1])
  })

  it('`as` changes the element and keeps the CSS of both', () => {
    const Static = styled(styled('button')`top: 1px;`)`left: 2px;`
    const Dynamic = styled(styled('button')`top: 1px;`)`left: ${(p) => p.$left as string};`
    for (const { type, props } of [render(Static, { as: 'a' }), render(Dynamic, { as: 'a', $left: '2px' })]) {
      expect(type).toBe('a')
      expect([values(props.class, 'top'), values(props.class, 'left')]).toEqual([['1px'], ['2px']])
    }
  })

  it('over a component that is not a styled one it passes its class on', () => {
    const Base = styled('i')`top: 1px;`
    const Plain: ComponentFn = (props) => h(Base, props)
    const { type, props } = render(styled(Plain)`top: 2px;`)
    expect(type).toBe(Plain)
    expect(values(props.class, 'top')).toEqual(['2px'])
  })

  it('a class, the children and other props of the user reach the element', () => {
    const Outer = styled(styled('a')`top: 1px;`)`top: 2px;`
    const { props, children } = render(Outer, { class: 'mine', href: '/x', children: ['text'] })
    expect(props.class).toMatch(/^pyr-\w+ pyr-\w+ mine$/)
    expect(props.href).toBe('/x')
    expect(children).toEqual(['text'])
  })

  it('brings the rules of every level back when the sheet dropped them', () => {
    const Outer = styled(styled('i')`top: 1px;`)`top: 2px;`
    const { class: name } = render(Outer).props
    sheet.clearAll()
    expect([generated(name).length, values(name, 'top')]).toEqual([2, []])
    expect(render(Outer).props.class).toBe(name)
    expect(values(name, 'top')).toEqual(['1px', '2px'])
  })
})

describe('the props of styled(Base)', () => {
  it('the CSS of Base reads them too, and no `$` prop reaches the element', () => {
    const Base = styled('i')`top: ${(p) => p.$top as string};`
    const Outer = styled(Base)`left: 1px;`
    const { props } = render(Outer, { $top: '5px' })
    expect([values(props.class, 'top'), values(props.class, 'left')]).toEqual([['5px'], ['1px']])
    expect(Object.keys(props)).toEqual(['class'])
  })

  it('a cached class counts what only the CSS of Base reads', () => {
    const reads = vi.fn((p: Record<string, unknown>) => (p.wide ? '9px' : '1px'))
    const Outer = styled(styled('i')`width: ${reads};`)`top: ${(p) => (p.$rocketstyle as { top: string }).top};`
    // The two objects that key the cache of a rocketstyle component.
    const keys = { $rocketstyle: { top: '1px' }, $rocketstate: {} }
    const width = (props: Record<string, unknown>) => values(render(Outer, { ...keys, ...props }).props.class, 'width')
    expect([width({ wide: true }), width({ wide: false }), width({ wide: true })]).toEqual([['9px'], ['1px'], ['9px']])
    expect(reads).toHaveBeenCalledTimes(2)
  })

  it('a cached class counts the theme that only the CSS of Base reads', () => {
    const Outer = styled(styled('i')`width: ${(p) => (p.theme as { width: string }).width};`)`top: 1px;`
    const keys = { $rocketstyle: {}, $rocketstate: {} }
    const under = (width: string) => h(TestThemeProvider, { theme: { width } }, h(Outer, keys))
    const el = mounted(h('p', null, under('1px'), under('9px'), under('1px')))
    expect([...el.children].map((child) => values(child.className, 'width'))).toEqual([['1px'], ['9px'], ['1px']])
  })

  it('reach the element when the filter of each level lets them', () => {
    const only = (...names: string[]) => ({ shouldForwardProp: (prop: string) => names.includes(prop) })
    const props = { id: 'x', title: 't', lang: 'en', custom: 'c', other: 'o' }
    const names = (Component: ComponentFn) => Object.keys(render(Component, props).props).filter((name) => name !== 'class')
    const Filtered = styled('i', only('id', 'lang', 'custom'))`top: 1px;`
    // The filter of the outer one does not switch off the one below it.
    expect(names(styled(Filtered, only('id', 'custom', 'other'))`top: 2px;`)).toEqual(['id', 'custom'])
    expect(names(styled(Filtered)`top: 2px;`)).toEqual(['id', 'lang', 'custom'])
    // `Base` has none, so it lets through what an element takes.
    expect(names(styled(styled('i')`top: 1px;`, only('id', 'other'))`top: 2px;`)).toEqual(['id'])
    // Three levels, and none in the middle.
    expect(names(styled(styled(Filtered)`top: 2px;`, only('lang'))`top: 3px;`)).toEqual(['lang'])
  })

  it('that start with `$` stop at the CSS, also when a filter names only what it refuses', () => {
    const but = (name: string) => ({ shouldForwardProp: (prop: string) => prop !== name })
    const names = (Component: ComponentFn) => Object.keys(render(Component, { $rocketstyle: {}, kind: 'k', other: 'o' }).props)
    const Base = styled('i', but('kind'))`top: 1px;`
    expect(names(styled(Base)`top: 2px;`)).toEqual(['class', 'other'])
    expect(names(styled(Base, but('other'))`top: 2px;`)).toEqual(['class'])
    expect(names(styled(styled(Base)`top: 2px;`)`top: ${(p) => p.kind as string};`)).toEqual(['class', 'other'])
  })

  it('reach a component below as they are, but for the `$` ones', () => {
    const Plain: ComponentFn = () => null
    const props = { $top: '1px', custom: 'c', href: '/x' }
    const Outer = styled(styled(Plain)`top: 1px;`, { shouldForwardProp: () => false })`top: 2px;`
    expect(Object.keys(render(Outer, props).props)).toEqual(['class', 'custom', 'href'])
  })
})

describe('styled(Base) with a class that changes', () => {
  it('changes the class of each level when the CSS of `Base` does', () => {
    const theme = signal('1px')
    const Base = styled('i')`left: ${(p) => (p.theme as { left: string }).left};`
    const Outer = styled(Base)`top: ${(p) => p.$rocketstyle as string};`
    const provided = {
      get theme() {
        return { left: theme() }
      },
    }
    const el = mounted(h(TestThemeProvider, provided, h(Outer, { $rocketstyle: () => '3px', class: 'mine' })))
    const before = generated(el.className)
    theme.set('2px')
    const after = generated(el.className)
    expect([before.length, after.length, before.filter((name) => after.includes(name))]).toEqual([2, 2, []])
    expect([values(el.className, 'left'), values(el.className, 'top'), el.classList.contains('mine')]).toEqual([
      ['2px'],
      ['3px'],
      true,
    ])
  })

  it('keeps the CSS of Base, runs the ref once and leaves the class of the user', () => {
    const theme = signal('1px')
    const Base = styled('i')`left: ${(p) => p.$left as string};`
    const Outer = styled(Base, { layer: 'rocketstyle' })`top: ${(p) => p.$rocketstyle as string};`
    const ref = vi.fn()
    const el = mounted(h(Outer, { $rocketstyle: () => theme(), $left: '7px', class: 'mine', innerRef: ref }))
    const read = () => [
      generated(el.className).length,
      values(el.className, 'left'),
      values(el.className, 'top'),
      el.classList.contains('mine'),
    ]
    expect(read()).toEqual([2, ['7px'], ['1px'], true])
    theme.set('2px')
    expect(read()).toEqual([2, ['7px'], ['2px'], true])
    expect(ref.mock.calls).toEqual([[el]])
  })
})

describe('style extraction', () => {
  // As the one of `@pyreon/unistyle`: a property has one variable on an element.
  const rewrite = (css: string, vars: Record<string, string>) =>
    css.replace(/([a-z-]+): ([^;]+);/g, (_all, name: string, value: string) => {
      vars[`--u-${name}`] = value

      return `${name}: var(--u-${name});`
    })

  it('leaves the values of several levels in their rules', () => {
    setStyleExtraction(true, rewrite)
    const Base = styled('i')`top: ${(p) => p.$top as string};`
    expect(render(Base, { $top: '1px' }).props.style).toEqual({ '--u-top': '1px' })
    const { props } = render(styled(Base)`top: 2px;`, { $top: '1px' })
    expect(props.style).toBeUndefined()
    expect(values(props.class, 'top')).toEqual(['1px', '2px'])
  })
})
