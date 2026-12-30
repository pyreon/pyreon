/** @jsxImportSource @pyreon/core */
import { h } from '@pyreon/core'
import type { Props } from '@pyreon/core'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
// Side-effect import: registers the unistyle theme engine, which is how the
// `.theme()` -> CSS bridge reaches `makeItResponsive` without rocketstyle
// depending on unistyle.
import '@pyreon/unistyle'
import { describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { rocketstyle } from '../index'

/**
 * A chain with `.theme()` and NO `.styles()` produces real CSS.
 *
 * `.theme()` supplies values; something has to render them. Before this, nothing
 * did unless the author also chained `.styles()` — so a theme-only chain
 * rendered COMPLETELY UNSTYLED in a browser, while `@pyreon/native-compiler`
 * reads the same `.theme()` statically and emits real view modifiers. One
 * declaration, fully styled on iOS/Android and bare on the web.
 *
 * Real Chromium, deliberately: styler writes rules through `insertRule`, whose
 * text is absent from `textContent`, so happy-dom cannot see whether any CSS
 * exists at all.
 *
 * A PLAIN TAG base, deliberately too: the bridge is not Element-specific, and
 * proving it on the simplest possible base keeps this suite from depending on
 * @pyreon/elements to say something about rocketstyle.
 */
describe('a theme-only rocketstyle chain', () => {
  const mountCard = (Card: unknown): HTMLElement => {
    const { container } = mountInBrowser(() => h(Card as never, {}, h('span', {}, 'hi')))
    return query(container, '[data-rocketstyle]')
  }

  it('renders its theme values as CSS', () => {
    const Card = rocketstyle()({ name: 'ThemeOnlyCard', component: 'div' as never }).theme(() => ({
      backgroundColor: '#6b7280',
      padding: 8,
    }))
    const node = mountCard(Card)
    expect(getComputedStyle(node).backgroundColor).toBe('rgb(107, 114, 128)')
    expect(getComputedStyle(node).padding).toBe('8px')
  })

  // The load-bearing negative. An explicit `.styles()` chain already owns the
  // bridge — that is exactly what `el` in @pyreon/ui/components does — so the
  // default must NOT also apply, or the theme is emitted twice.
  it('does NOT double-apply when the author chained their own .styles()', () => {
    const Card: never = rocketstyle()({ name: 'ExplicitStylesCard', component: 'div' as never })
      .theme(() => ({ backgroundColor: '#6b7280' }))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .styles((css: any) => css`background-color: rgb(1, 2, 3);`) as never
    const node = mountCard(Card)
    // The author's own rule is the only one, so it wins outright rather than
    // racing a second copy of the theme.
    expect(getComputedStyle(node).backgroundColor).toBe('rgb(1, 2, 3)')
  })

  it('leaves pseudo-state groups out of the base declarations', () => {
    // The group is a rule of its own state, so it says nothing while the mouse is elsewhere.
    const Card = rocketstyle()({ name: 'PseudoCard', component: 'div' as never }).theme(() => ({
      backgroundColor: '#6b7280',
      hover: { backgroundColor: '#111111' },
    }))
    const node = mountCard(Card)
    expect(getComputedStyle(node).backgroundColor).toBe('rgb(107, 114, 128)')
  })

  // #4324: a `backgroundImage` that is already a CSS <image> must reach the
  // sheet verbatim. It used to be wrapped as `url(linear-gradient(…))`, which
  // Chromium rejects, so the computed value fell back to `none`.
  it('emits a gradient backgroundImage verbatim, not wrapped in url()', () => {
    const Card = rocketstyle()({ name: 'GradientCard', component: 'div' as never }).theme(() => ({
      backgroundImage: 'linear-gradient(95deg, #FF1F8C, #FF5E1A)',
    }))
    const node = mountCard(Card)
    const rules = [...document.styleSheets]
      .flatMap((s) => {
        try {
          return [...s.cssRules].map((r) => r.cssText)
        } catch {
          return []
        }
      })
      .join('\n')
    expect(rules).toContain('background-image: linear-gradient(')
    expect(rules).not.toContain('url(linear-gradient(')
    expect(getComputedStyle(node).backgroundImage).toBe(
      'linear-gradient(95deg, rgb(255, 31, 140), rgb(255, 94, 26))',
    )
  })

  it('still wraps a bare image path in url()', () => {
    const Card = rocketstyle()({ name: 'PathImageCard', component: 'div' as never }).theme(() => ({
      backgroundImage: '/img/hero.png',
    }))
    const node = mountCard(Card)
    expect(getComputedStyle(node).backgroundImage).toMatch(/^url\(".*\/img\/hero\.png"\)$/)
  })
})

// #5376: the groups of the theme apply in the state that the browser knows, and only there.
describe('the states of a theme-only chain', () => {
  const [IDLE, HOVER, FOCUS, ACTIVE, DISABLED] = [1, 2, 3, 4, 5].map((n) => `rgb(${n}, 0, 0)`)
  const theme = {
    backgroundColor: IDLE,
    outline: 'none',
    hover: { backgroundColor: HOVER },
    focus: { outline: `2px solid ${FOCUS}` },
    active: { color: ACTIVE },
    disabled: { backgroundColor: DISABLED },
  }
  const show = (component: string, props: Props = {}, provider = false) => {
    const Themed = rocketstyle()({ name: `States-${component}-${provider}`, component: component as never })
      .theme(theme as never)
      .config({ provider } as never)
    const { container } = mountInBrowser(() =>
      h('div', { style: 'padding: 40px' }, h('button', { id: 'before' }, 'before'), h(Themed as never, props, 'themed')),
    )

    return { el: query(container, '[data-rocketstyle]'), before: query(container, '#before') }
  }
  const background = (el: Element) => getComputedStyle(el).backgroundColor
  const outline = (el: Element) => getComputedStyle(el).outlineStyle

  it.each([['a component', false], ['a provider', true]])('%s: the mouse', async (_name, provider) => {
    const { el, before } = show('button', {}, provider)
    expect(background(el)).toBe(IDLE)
    await userEvent.hover(el)
    expect(background(el)).toBe(HOVER)
    expect(getComputedStyle(el).color).not.toBe(ACTIVE)
    await userEvent.hover(before)
    expect(background(el)).toBe(IDLE)
  })

  it.each([['a component', false], ['a provider', true]])('%s: a ring for the keyboard, and none for a click', async (_name, provider) => {
    const { el, before } = show('button', {}, provider)
    await userEvent.click(el)
    expect(document.activeElement).toBe(el)
    expect(outline(el)).toBe('none')
    await userEvent.click(before)
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(el)
    expect(outline(el)).toBe('solid')
  })

  it('active while the button of the mouse is down', async () => {
    let color = ''
    const { el } = show('button', { onMouseDown: () => (color = getComputedStyle(el).color) })
    await userEvent.click(el)
    expect(color).toBe(ACTIVE)
    expect(getComputedStyle(el).color).not.toBe(ACTIVE)
  })

  it.each([
    ['disabled', 'button', { disabled: true }],
    ['aria-disabled', 'a', { 'aria-disabled': 'true' }],
  ])('%s: its look stays under the mouse', async (_name, component, props) => {
    const { el } = show(component, props)
    expect(background(el)).toBe(DISABLED)
    await userEvent.hover(el, { force: true })
    expect(background(el)).toBe(DISABLED)
  })

  it('a button in a disabled fieldset is disabled too', () => {
    const Button = rocketstyle()({ name: 'InFieldset', component: 'button' as never }).theme(theme as never)
    const { container } = mountInBrowser(() => h('fieldset', { disabled: true }, h(Button as never, null, 'x')))
    expect(background(query(container, '[data-rocketstyle]'))).toBe(DISABLED)
  })
})
