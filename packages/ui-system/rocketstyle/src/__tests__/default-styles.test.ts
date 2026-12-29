/**
 * #5376: the groups of a `.theme()` (`hover`, `focus`, `active`, `disabled`, `readOnly`, `pressed`) become CSS in a chain
 * without `.styles()`. The CSS is read here as the text that the styler gives to the browser; whether it applies is in
 * `theme-only-chain-styles.browser.test.tsx`.
 */
import { h } from '@pyreon/core'
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { sheet } from '@pyreon/styler'
import { mountReactive } from '@pyreon/test-utils'
import { init, PyreonUI } from '@pyreon/ui-core'
import { getThemeEngine, setThemeEngine } from '@pyreon/ui-core/internal'
import { breakpoints, makeItResponsive, styles } from '@pyreon/unistyle'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { rocketstyle } from '../index'

const written = new Map<string, string>()
const insertLevels = sheet.insertLevels.bind(sheet)

beforeAll(() => {
  sheet.insertLevels = (levels, use) => {
    const names = insertLevels(levels, use)
    for (const [index, name] of names.split(' ').entries()) if (levels[index]) written.set(name, levels[index][0])

    return names
  }
})

afterAll(() => {
  sheet.insertLevels = insertLevels
})

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

const show = (node: VNodeChild, mode: 'light' | 'dark' = 'light'): HTMLElement => {
  const { cleanup, container } = mountReactive(h(PyreonUI, { theme: breakpoints as never, mode }, node))
  stops.push(cleanup)

  return container
}

/** The CSS of an element: its classes, resolved to what the styler wrote for them. */
const cssOf = (el: Element): string =>
  [...el.classList]
    .map((name) => written.get(name) ?? '')
    .join('')
    .replace(/\s*([{};:,])\s*/g, '$1')
    .replace(/;+/g, ';')

type Theme = Record<string, unknown>
let made = 0

/** `rocketstyle` without the types of a finished component: each test writes its own theme. */
const chain = (component = 'button') =>
  rocketstyle()({ name: `Default${++made}`, component: component as never }) as unknown as {
    theme: (theme: Theme | ((theme: Theme, mode: (light: unknown, dark: unknown) => unknown) => Theme)) => Chain
  }

type Chain = ComponentFn<Props> & {
  theme: ReturnType<typeof chain>['theme']
  states: (states: Record<string, Theme>) => Chain
  config: (options: Record<string, unknown>) => Chain
  styles: (styles: (css: (...args: any[]) => unknown) => unknown) => Chain
}

const css = (component: Chain, props: Props = {}, mode?: 'light' | 'dark'): string =>
  cssOf(show(h(component, props, 'x'), mode).querySelector('[data-rocketstyle]')!)

const DISABLED = '&:is(:disabled,[aria-disabled=true])'

describe('a group of the theme is a rule of its state', () => {
  it.each([
    ['hover', '&:hover'],
    ['focus', '&:focus-visible'],
    ['active', '&:active'],
    ['readOnly', '&[readonly]'],
    ['disabled', DISABLED],
  ])('%s is %s', (group, selector) => {
    const text = css(chain().theme({ color: 'red', [group]: { color: 'gold', opacity: 0.5 } }))
    expect(text).toContain(`${selector}{color:gold;`)
    expect(text).toContain('opacity:0.5')
    // The base comes first, and only once.
    expect(text.indexOf('color:red')).toBeLessThan(text.indexOf(selector))
    expect(text.match(/color:red/g)).toHaveLength(1)
  })

  it('all of them, in the order in which the later one wins', () => {
    const one = { color: 'gold' }
    const text = css(chain().theme({ disabled: one, active: one, focus: one, readOnly: one, hover: one, pressed: one }))
    expect(text.match(/&[^{]+(?=\{)/g)).toEqual(['&:hover', '&[readonly]', '&:focus-visible', '&:active', DISABLED])
  })

  it('the group of a choice is merged over the one of the theme', () => {
    const Button = chain()
      .theme({ hover: { color: 'gold', opacity: 0.9 } })
      .states({ danger: { hover: { color: 'tomato' } } })
    expect(css(Button)).toContain('&:hover{color:gold;')
    const danger = css(Button, { state: 'danger' })
    expect(danger).toContain('&:hover{color:tomato;')
    expect(danger).toContain('opacity:0.9')
    expect(danger).not.toContain('gold')
  })

  it('a value per breakpoint is a media query in the rule', () => {
    const text = css(chain().theme({ hover: { color: { xs: 'gold', md: 'tomato' } } }))
    expect(text).toMatch(/&:hover\{color:gold;@media[^{]+\{color:tomato;\}/)
  })

  it('mode() gives each mode its value', () => {
    const Button = chain().theme((_theme, mode) => ({ hover: { color: mode('gold', 'tomato') } }))
    expect(css(Button)).toContain('&:hover{color:gold;')
    expect(css(Button, {}, 'dark')).toContain('&:hover{color:tomato;')
  })

  it('mode() with CSS variables', () => {
    init({ cssVariables: true })
    try {
      expect(css(chain().theme((_theme, mode) => ({ hover: { color: mode('gold', 'tomato') } })))).toMatch(/&:hover\{color:var\(--px-m-\w+\);/)
    } finally {
      init({ cssVariables: false })
    }
  })
})

describe('what does not change', () => {
  it('a theme without a group, or with an empty one, has the CSS of its values only', () => {
    const plain = css(chain().theme({ color: 'red', padding: 8 }))
    expect(plain).toMatch(/^;?padding:[\w.]+;color:red;$/)
    expect(css(chain().theme({ color: 'red', padding: 8, hover: {} }))).toBe(plain)
  })

  it('a chain with its own .styles() writes its groups itself', () => {
    const own = chain()
      .theme({ color: 'red', hover: { color: 'gold' } })
      .styles((tag) => tag`color: ${({ $rocketstyle }: { $rocketstyle: Theme }) => $rocketstyle.color};`)
    expect(css(own)).toBe('color:red;')
  })

  it('there is no CSS from a theme without unistyle', () => {
    const engine = getThemeEngine()
    setThemeEngine({ ...engine, responsiveStyles: () => undefined })
    try {
      expect(css(chain().theme({ color: 'red', hover: { color: 'gold' } }))).toBe('')
    } finally {
      setThemeEngine(engine)
    }
  })

  it('looks as the step that an app wrote by hand', () => {
    const theme = { color: 'red', hover: { color: 'gold' }, focus: { opacity: 1 }, active: { opacity: 0.8 }, disabled: { opacity: 0.5 } }
    const byHand = chain()
      .theme(theme)
      .styles(
        (tag) => tag`
          ${({ $rocketstyle }: { $rocketstyle: Record<string, Theme> }) => {
            const { hover, focus, active, disabled, readOnly: _readOnly, pressed: _pressed, ...rest } = $rocketstyle
            const toCss = (values: Theme = {}) => makeItResponsive({ theme: values, styles, css: tag as never })

            return tag`${toCss(rest)}; &:hover { ${toCss(hover)}; } &:focus-visible { ${toCss(focus)}; } &:active { ${toCss(active)}; } &:disabled { ${toCss(disabled)}; }`
          }}
        `,
      )
    expect(css(chain().theme(theme)).replace(DISABLED, '&:disabled')).toBe(css(byHand))
  })
})

describe('a state as a flag', () => {
  const groups = { hover: { color: 'gold' }, readOnly: { color: 'gray' }, focus: { color: 'navy' }, active: { color: 'tomato' }, pressed: { color: 'plum' }, disabled: { color: 'silver' } }

  it.each(Object.entries(groups))('%s as a prop counts without its selector, and as strongly', (group, { color }) => {
    expect(css(chain().theme({ [group]: { color } }), { [group]: true })).toContain(`&&{color:${color};`)
    expect(css(chain().theme({ [group]: { color } }), { [group]: false })).not.toContain('&&')
  })

  it('readonly, as HTML spells it', () => {
    expect(css(chain('input').theme({ readOnly: { color: 'gray' } }), { readonly: true })).toContain('&&{color:gray;')
  })

  it('pressed has no selector: without the flag nothing is written', () => {
    expect(css(chain().theme({ pressed: { color: 'plum' } }))).toBe('')
  })

  it('a disabled component does not answer to the mouse, and keeps its focus', () => {
    const text = css(chain().theme(groups), { disabled: true, hover: true, pressed: true })
    expect(text).not.toMatch(/gold|tomato|plum/)
    expect(text).toContain('&:focus-visible{color:navy;')
    expect(text).toContain('&&{color:silver;')
    expect(text.indexOf('navy')).toBeLessThan(text.indexOf('silver'))
  })

  it('follows a signal', () => {
    const disabled = signal(false)
    const Button = chain().theme({ hover: { color: 'gold' }, disabled: { color: 'silver' } })
    const props = Object.defineProperty({}, 'disabled', { get: () => disabled(), enumerable: true, configurable: true })
    const el = show(h(Button, props, 'x')).querySelector('button')!
    expect(cssOf(el)).toContain('&:hover{color:gold;')
    disabled.set(true)
    expect(cssOf(el)).not.toContain('gold')
    expect(cssOf(el)).toContain('&&{color:silver;')
  })

  it('comes from the parent of a consumer', () => {
    const Row = chain('div').theme({ color: 'red' }).config({ provider: true })
    const Icon = chain('i')
      .theme({ hover: { color: 'gold' } })
      .config({ consumer: (ctx: (read: (parent: { pseudo: object }) => object) => object) => ctx(({ pseudo }) => ({ pseudo })) })
    const root = show(h(Row, null, h(Icon, null)))
    const icon = root.querySelector('i')!
    expect(cssOf(icon)).toContain('&:hover{color:gold;')
    root.querySelector('[data-rocketstyle]')!.dispatchEvent(new MouseEvent('mouseenter'))
    expect(cssOf(icon)).toContain('&&{color:gold;')
  })
})

describe('a provider', () => {
  const Row = () => chain('div').theme({ hover: { color: 'gold' }, focus: { color: 'navy' }, pressed: { color: 'plum' }, disabled: { color: 'silver' } }).config({ provider: true })

  it('leaves its own mouse and focus to the selectors: a click makes no focus ring', () => {
    const el = show(h(Row(), null, 'x')).querySelector('[data-rocketstyle]')!
    const before = el.className
    for (const type of ['mouseenter', 'mousedown', 'focus', 'focusin']) el.dispatchEvent(new Event(type, { bubbles: true }))
    expect(el.className).toBe(before)
    expect(cssOf(el)).toContain('&:hover{color:gold;')
    expect(cssOf(el)).toContain('&:focus-visible{color:navy;')
  })

  it('keeps no state when its class changes under the mouse', () => {
    const state = signal('calm')
    const Card = Row().states({ calm: { opacity: 1 }, busy: { opacity: 0.5 } })
    const props = Object.defineProperty({}, 'state', { get: () => state(), enumerable: true, configurable: true })
    const el = show(h(Card, props, 'x')).querySelector('[data-rocketstyle]')!
    for (const type of ['mouseenter', 'mousedown', 'focus', 'focusin']) el.dispatchEvent(new Event(type, { bubbles: true }))
    state.set('busy')
    expect(cssOf(el)).toContain('opacity:0.5')
    expect(cssOf(el)).not.toContain('&&')
  })

  it('can be disabled', () => {
    const text = css(Row(), { disabled: true })
    expect(text).toContain('&&{color:silver;')
    expect(text).not.toContain('gold')
  })
})
