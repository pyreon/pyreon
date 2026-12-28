/** @jsxImportSource @pyreon/core */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, Portal } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { sheet, styled } from '@pyreon/styler'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { init, PyreonUI, type PyreonUIProps } from '@pyreon/ui-core'
import '@pyreon/unistyle'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import rocketstyle from '../init'

// Real-Chromium lock for the scope of a NESTED provider under cssVariables.
//
// Every provider names its variables after the path in the theme, so two themes
// have the same names. A nested provider used to write its values into the one
// `:root` block of the page, and the whole page took them.

const themeOf = (accent: string) => ({
  rootSize: 16,
  breakpoints: { xs: 0 },
  color: { accent, text: 'rgb(1, 1, 1)' },
})

type Theme = ReturnType<typeof themeOf>

const RED = 'rgb(255, 0, 0)'
const BLUE = 'rgb(0, 0, 255)'
const GREEN = 'rgb(0, 128, 0)'
const DARK_TEXT = 'rgb(9, 9, 9)'
const red = themeOf(RED)
const blue = themeOf(BLUE)

const Base: ComponentFn<{ id?: string; class?: string; children?: VNodeChild }> = (props) =>
  h('span', props, props.children)

const Box = rocketstyle()
  .withTheme<Theme>()({ name: 'NestedBox', component: Base })
  .theme((t, mode) => ({
    color: t.color.accent,
    backgroundColor: mode(t.color.accent, DARK_TEXT),
  }))

/** Reads the theme once, so only the variables tell it about a change. */
const Plain = styled('i')<{ theme?: Theme }>`color: ${({ theme }) => theme?.color.accent};`

const ui = (props: PyreonUIProps, ...children: VNodeChild[]) =>
  h(PyreonUI, { ...props }, ...children)

const box = (id: string) => h(Box, { id }, id)
const style = (id: string) => getComputedStyle(document.getElementById(id)!)
const color = (id: string) => style(id).color
const background = (id: string) => style(id).backgroundColor

describe('nested PyreonUI under cssVariables', () => {
  beforeEach(() => init({ cssVariables: true }))
  afterEach(() => {
    init({ cssVariables: false })
    document.documentElement.removeAttribute('data-theme')
    sheet.clearCache()
  })

  it('a theme holds in its own part of the page only', () => {
    const { unmount } = mountInBrowser(
      ui({ theme: red }, box('before'), ui({ theme: blue }, box('inside')), box('after')),
    )
    expect(color('before')).toBe(RED)
    expect(color('inside')).toBe(BLUE)
    expect(color('after')).toBe(RED)
    // A mode pair refers to the theme too, so it follows the scope.
    expect(background('before')).toBe(RED)
    expect(background('inside')).toBe(BLUE)
    unmount()
  })

  it('a provider without a theme keeps the theme around it', () => {
    const { container, unmount } = mountInBrowser(
      ui({ theme: red }, ui({ theme: blue }, ui({ inversed: true }, box('inversed')))),
    )
    expect(color('inversed')).toBe(BLUE)
    expect(background('inversed')).toBe(DARK_TEXT)
    // The wrapper takes no part in the layout, without an inline style.
    const wrapper = container.querySelector('[data-theme="dark"]')!
    expect(wrapper.hasAttribute('style')).toBe(false)
    expect(getComputedStyle(wrapper).display).toBe('contents')
    unmount()
  })

  it('a rule of the app for its children does not turn the wrapper into a box', () => {
    const { container, unmount } = mountInBrowser(
      h('div', { class: 'late-parent' }, ui({ theme: red }, ui({ theme: blue }, box('child')))),
    )
    const wrapper = container.querySelector('[data-theme]')!
    // After the wrapper's rule, and more specific than its class.
    const late = document.head.appendChild(document.createElement('style'))
    late.textContent = 'div.late-parent > * { display: flex; } div.late-parent { color: red; }'
    expect(wrapper.parentElement!.className).toBe('late-parent')
    expect(getComputedStyle(wrapper).display).toBe('contents')
    expect(color('child')).toBe(BLUE)
    late.remove()
    unmount()
  })

  it('a theme that changes, comes and goes keeps to its scope', () => {
    const theme = signal<Theme | undefined>(blue)
    const { unmount } = mountInBrowser(
      ui(
        { theme: red },
        box('outside'),
        h(PyreonUI, {
          get theme() {
            return theme()
          },
          children: box('inside'),
        }),
      ),
    )
    expect(color('inside')).toBe(BLUE)
    theme.set(themeOf(GREEN))
    expect(color('inside')).toBe(GREEN)
    expect(color('outside')).toBe(RED)
    theme.set(undefined)
    expect(color('inside')).toBe(RED)
    unmount()
  })

  it('a theme that only a nested provider has is followed, in its own part of the page', () => {
    const page = () => getComputedStyle(document.documentElement).getPropertyValue('--px-color-accent')
    const before = page()
    const theme = signal(red)
    const { unmount } = mountInBrowser(
      ui({ mode: 'dark' }, ui({ theme: () => theme() }, h(Plain, { id: 'inside' }))),
    )
    expect(color('inside')).toBe(RED)
    theme.set(blue)
    expect(color('inside')).toBe(BLUE)
    expect(page()).toBe(before)
    unmount()
  })

  it('plain `styled` components follow the theme of their own provider', () => {
    const page = signal(red)
    const part = signal(blue)
    const { unmount } = mountInBrowser(
      ui({ theme: () => page() }, h(Plain, { id: 'outside' }), ui({ theme: () => part() }, h(Plain, { id: 'inside' }))),
    )
    expect([color('outside'), color('inside')]).toEqual([RED, BLUE])
    part.set(themeOf(GREEN))
    expect([color('outside'), color('inside')]).toEqual([RED, GREEN])
    page.set(blue)
    expect([color('outside'), color('inside')]).toEqual([BLUE, GREEN])
    unmount()
  })

  /** The rules of wrappers, which declare the variables of a theme. */
  const wrapperRules = () =>
    [...document.querySelectorAll<HTMLStyleElement>('style[data-pyreon-styler]')]
      .flatMap((el) => [...el.sheet!.cssRules] as CSSStyleRule[])
      .filter((rule) => rule.style?.display === 'contents')
      .map((rule) => rule.style.getPropertyValue('--px-color-accent').trim())

  it('equal themes share one rule, which goes with the last wrapper that uses it', async () => {
    const theme = signal(blue)
    const { container, unmount } = mountInBrowser(
      ui(
        { theme: red },
        ui({ theme: () => theme() }, box('changing')),
        ui({ theme: themeOf(BLUE) }, box('equal')),
      ),
    )
    const wrappers = container.querySelectorAll('[data-theme]')
    expect(wrappers).toHaveLength(2)
    expect(wrappers[0]!.className).toMatch(/^pyr-/)
    expect(wrappers[0]!.className).toBe(wrappers[1]!.className)

    expect(wrapperRules()).toEqual([BLUE])

    for (let i = 0; i < 50; i++) theme.set(themeOf(`rgb(1, 2, ${i})`))
    await Promise.resolve()
    expect(wrapperRules()).toEqual([BLUE, 'rgb(1, 2, 49)'])
    expect(color('changing')).toBe('rgb(1, 2, 49)')
    expect(color('equal')).toBe(BLUE)
    // Back to a theme that is still in use, and to one that is gone.
    theme.set(blue)
    await Promise.resolve()
    expect(wrapperRules()).toEqual([BLUE])
    theme.set(themeOf('rgb(1, 2, 3)'))
    expect(color('changing')).toBe('rgb(1, 2, 3)')
    unmount()
    await Promise.resolve()
    expect(wrapperRules()).toEqual([])
  })

  it('a wrapper that is still on the page after its provider keeps its look', async () => {
    const { container, unmount } = mountInBrowser(ui({ theme: red }, ui({ theme: blue }, box('leaving'))))
    // What a leave animation does: the element goes later than the component.
    const wrapper = container.querySelector('[data-theme]')!
    const host = document.body.appendChild(document.createElement('div'))
    const copy = host.appendChild(wrapper.cloneNode(true)) as HTMLElement
    unmount()
    await Promise.resolve()
    const { color: accent } = getComputedStyle(copy.querySelector('#leaving')!)
    expect(accent).toBe(BLUE)
    expect(getComputedStyle(copy).display).toBe('contents')
    host.remove()
  })

  it('a hot reload of the styles leaves the theme of a mounted provider', () => {
    const { container, unmount } = mountInBrowser(ui({ theme: red }, ui({ theme: blue }, box('mounted'))))
    const wrapper = container.querySelector('[data-theme]')!
    const accent = () => getComputedStyle(wrapper).getPropertyValue('--px-color-accent').trim()
    expect(accent()).toBe(BLUE)
    sheet.clearAll()
    expect(accent()).toBe(BLUE)
    unmount()
  })

  it('a portal takes the theme and the mode of the place it is opened from', async () => {
    const open = signal(false)
    const inner = signal(blue)
    const portal = (id: string) => h(Portal, { target: document.body, children: box(id) })
    const { unmount } = mountInBrowser(
      ui(
        { theme: red },
        portal('root-portal'),
        ui(
          { theme: () => inner() },
          () => (open() ? portal('late-portal') : null),
          // The theme comes from the provider above this one.
          ui({ mode: 'dark' }, portal('dark-portal')),
        ),
      ),
    )
    expect(color('root-portal')).toBe(RED)
    expect(background('root-portal')).toBe(RED)
    expect(color('dark-portal')).toBe(BLUE)
    expect(background('dark-portal')).toBe(DARK_TEXT)

    open.set(true)
    expect(color('late-portal')).toBe(BLUE)
    expect(background('late-portal')).toBe(BLUE)
    inner.set(themeOf(GREEN))
    expect(color('late-portal')).toBe(GREEN)
    expect(color('dark-portal')).toBe(GREEN)
    expect(color('root-portal')).toBe(RED)
    // One rule for the provider and its portals, which stays when one of them closes.
    await Promise.resolve()
    expect(wrapperRules().filter(Boolean)).toEqual([GREEN])
    open.set(false)
    await Promise.resolve()
    expect(color('dark-portal')).toBe(GREEN)

    unmount()
    expect(document.getElementById('late-portal')).toBeNull()
    expect(document.body.querySelector('[data-theme]')).toBeNull()
    await Promise.resolve()
    expect(wrapperRules()).toEqual([])
  })

  it('a portal without a target, or with a function for it, takes the theme along', () => {
    const modals = document.body.appendChild(document.createElement('div'))
    const { unmount } = mountInBrowser(
      ui(
        { theme: red },
        ui({ theme: blue }, h(Portal, null, box('in-body')), h(Portal, { target: () => modals }, box('in-modals'))),
      ),
    )
    expect(color('in-body')).toBe(BLUE)
    expect(color('in-modals')).toBe(BLUE)
    expect(modals.querySelector('[data-theme] #in-modals')).not.toBeNull()
    unmount()
    expect(modals.childNodes.length).toBe(0)
    modals.remove()
  })

  it('a portal into an SVG gets no wrapper, which would not draw', () => {
    const svg = document.body.appendChild(
      document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    )
    const { unmount } = mountInBrowser(
      ui({ theme: red }, ui({ theme: blue }, h(Portal, { target: svg, children: h('circle', { r: 1 }) }))),
    )
    expect(svg.querySelector('circle')!.parentNode).toBe(svg)
    unmount()
    svg.remove()
  })

  it('a portal without a target says so and renders nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const target = document.getElementById('missing')!
    const { container, unmount } = mountInBrowser(
      ui({ theme: red }, ui({ theme: blue }, box('near'), h(Portal, { target, children: box('lost') }))),
    )
    expect(warn.mock.calls.flat().join()).toContain('received a falsy `target`')
    expect(container.querySelector('#near')).not.toBeNull()
    expect(document.getElementById('lost')).toBeNull()
    warn.mockRestore()
    unmount()
  })

  it('a portal into a foreignObject takes the theme along', () => {
    const svg = document.body.appendChild(
      document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    )
    const target = svg.appendChild(
      document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject'),
    )
    const { unmount } = mountInBrowser(
      ui({ theme: red }, ui({ theme: blue }, h(Portal, { target, children: box('foreign') }))),
    )
    expect(color('foreign')).toBe(BLUE)
    unmount()
    svg.remove()
  })

  it('the wrapper takes no part in the layout where the stylesheet of the page is missing', () => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    const frameBody = frame.contentDocument!.body
    const frameSvg = frameBody.appendChild(
      frame.contentDocument!.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    )
    const host = document.body.appendChild(document.createElement('div'))
    const inShadow = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('main'))
    const { unmount } = mountInBrowser(
      ui(
        { theme: red },
        ui(
          { theme: blue },
          h(Portal, { target: frameBody, children: box('in-frame') }),
          h(Portal, { target: frameSvg, children: h('circle', { r: 1 }) }),
          h(Portal, { target: inShadow, children: box('in-shadow') }),
        ),
      ),
    )
    for (const parent of [frameBody, inShadow]) {
      const wrapper = parent.querySelector('[data-theme]')!
      expect(getComputedStyle(wrapper).display).toBe('contents')
    }
    expect(frameSvg.querySelector('circle')!.parentNode).toBe(frameSvg)
    unmount()
    host.remove()
    frame.remove()
  })
})
