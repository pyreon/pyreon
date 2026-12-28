/** What a provider with CSS variables gives a Portal: its content leaves the wrapper, so it gets a scope of its own. */
import { h, popContext, useContext, type VNode, type VNodeChild } from '@pyreon/core'
import { getContextStackLength, PortalWrapperContext } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { sheet } from '@pyreon/styler'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { init } from '../config'
import { PyreonUI } from '../PyreonUI'
import '@pyreon/unistyle'

const themeOf = (small: number) => ({ rootSize: 16, breakpoints: { xs: 0 }, spacing: { small } })

beforeEach(() => init({ cssVariables: true }))

afterEach(() => {
  // A direct call has no component scope, so its contexts stay on the stack.
  while (getContextStackLength() > 0) popContext()
  init({ cssVariables: false })
  sheet.clearCache()
})

/** The rule of the class that `scope` has now. */
const ruleOf = (scope: VNodeChild): string => {
  const name = ((scope as VNode).props as { class: () => string }).class()

  return [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).find((css) => css.includes(name)) ?? ''
}

const leaves = (scope: VNodeChild) => ((scope as VNode).props as { ref: (el: Element | null) => void }).ref(null)

/** What the provider in scope makes of the content of a portal into `target`. */
const inPortal = (target: Element | ShadowRoot, content: VNodeChild = 'content') => useContext(PortalWrapperContext)!(content, target)

const svg = (name: string) => document.createElementNS('http://www.w3.org/2000/svg', name)

describe('the content of a Portal in a nested provider', () => {
  it('stands in a wrapper with the mode and the theme of the provider', () => {
    PyreonUI({ theme: themeOf(8), children: null })
    PyreonUI({ theme: themeOf(32), mode: 'dark', children: null })
    const scope = inPortal(document.body)

    expect(scope).toMatchObject({ type: 'div', children: ['content'], props: { style: { display: 'contents' } } })
    expect(((scope as VNode).props as Record<string, () => string>)['data-theme']!()).toBe('dark')
    expect(ruleOf(scope)).toContain('--px-spacing-small: 2rem')
  })

  it('has the theme of the provider further up when the nearest one has none', () => {
    PyreonUI({ theme: themeOf(8), children: null })
    PyreonUI({ theme: themeOf(48), children: null })
    PyreonUI({ inversed: true, children: null })

    expect(ruleOf(inPortal(document.body))).toContain('--px-spacing-small: 3rem')
  })

  it('declares nothing when only the provider of the page has a theme', () => {
    PyreonUI({ theme: themeOf(8), children: null })
    PyreonUI({ inversed: true, children: null })

    expect(ruleOf(inPortal(document.body))).not.toContain('--px-')
  })

  it('follows the theme, and its rule goes with the wrapper', async () => {
    const small = signal(16)
    PyreonUI({ theme: themeOf(8), children: null })
    PyreonUI({ theme: () => themeOf(small()), children: null })
    const scope = inPortal(document.body)
    expect(ruleOf(scope)).toContain('--px-spacing-small: 1rem')
    small.set(80)
    expect(ruleOf(scope)).toContain('--px-spacing-small: 5rem')
    const rules = () => [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).join()
    await Promise.resolve()
    expect(rules()).not.toContain('--px-spacing-small: 1rem')

    leaves(scope)
    await Promise.resolve()
    expect(rules()).not.toContain('--px-spacing-small: 5rem')
  })

  it('has no wrapper in an SVG, which draws no div, but has one in a foreignObject', () => {
    PyreonUI({ theme: themeOf(8), children: null })
    PyreonUI({ theme: themeOf(32), children: null })
    const circle = h('circle', null)

    expect(inPortal(svg('g'), circle)).toBe(circle)
    expect(inPortal(svg('foreignObject'), circle)).toMatchObject({ type: 'div', children: [circle] })
  })

  it('has one in a shadow root, which has no name of its own', () => {
    PyreonUI({ theme: themeOf(8), children: null })
    PyreonUI({ theme: themeOf(32), children: null })
    const root = document.createElement('div').attachShadow({ mode: 'open' })

    expect(inPortal(root)).toMatchObject({ type: 'div' })
  })

  it('has none from the provider of the page: its variables are on the page', () => {
    PyreonUI({ theme: themeOf(8), children: null })

    expect(useContext(PortalWrapperContext)).toBeNull()
  })
})
