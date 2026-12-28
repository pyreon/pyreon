/**
 * What a rocketstyle definition renders, read back as computed styles in a
 * real browser: one block per behaviour that once came out wrong.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { css as cssTag, sheet, styled, useThemeAccessor } from '@pyreon/styler'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { init, PyreonUI } from '@pyreon/ui-core'
import { breakpoints } from '@pyreon/unistyle'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Provider from '../context/context'
import rocketstyle from '../init'
import * as colors from './theme-colors'

const Base: ComponentFn<{ id?: string; children?: VNodeChild }> = (props) => h('div', props, props.children)
const rs = (name: string) => rocketstyle()({ name, component: Base })

const RED = 'rgb(255, 0, 0)'
const BLUE = 'rgb(0, 0, 255)'
const BLACK = 'rgb(0, 0, 0)'
const WHITE = 'rgb(255, 255, 255)'

/** Mount `node` and read a computed property of `#id`. */
const mount = (node: VNodeChild) => {
  const { container } = mountInBrowser(node)

  return {
    el: (id: string) => container.querySelector<HTMLElement>(`#${id}`)!,
    color: (id: string) => getComputedStyle(container.querySelector(`#${id}`)!).color,
  }
}

afterEach(() => {
  init({ cssVariables: false })
  sheet.clearCache()
})

describe('multiple: the last name in the list wins', () => {
  const Label = rs('Label').multiple({ a: { color: 'red' }, b: { color: 'blue' } })

  it('for both orders of the same names', () => {
    const { color } = mount(
      h(
        PyreonUI,
        { theme: breakpoints },
        h(Label, { id: 'ab', multiple: ['a', 'b'] }, 'one'),
        h(Label, { id: 'ba', multiple: ['b', 'a'] }, 'two'),
      ),
    )
    expect([color('ab'), color('ba')]).toEqual([BLUE, RED])
  })
})

describe('mode() inside a modifier function', () => {
  // `strong` closes over the pair factory of `.modifiers()`, `own` uses the one it is given.
  // Built per test: the pairs of a definition reach the sheet once, when its theme first resolves.
  const defineLabel = () => rs('ModeLabel')
    .theme({ color: 'red' })
    .modifiers((_theme, mode) => ({
      strong: () => ({ color: mode('black', 'white'), hover: { color: mode('red', 'blue') } }),
      own: (_current, _theme2, ownMode) => ({ color: ownMode('black', 'white') }),
    }))
    .styles((css) => css`
      color: ${({ $rocketstyle }) => $rocketstyle.color};
      border-color: ${({ $rocketstyle }) => $rocketstyle.hover.color};
    `)

  for (const cssVariables of [false, true]) {
    for (const [mode, text, border] of [
      ['light', BLACK, RED],
      ['dark', WHITE, BLUE],
    ] as const) {
      it(`resolves for ${mode} mode with cssVariables: ${cssVariables}`, () => {
        init({ cssVariables })
        const Label = defineLabel()
        const { color, el } = mount(
          h(
            PyreonUI,
            { theme: breakpoints, mode },
            h(Label, { id: 'strong', modifier: 'strong' }, 'a'),
            h(Label, { id: 'own', modifier: 'own' }, 'b'),
          ),
        )
        expect([color('strong'), color('own')]).toEqual([text, text])
        expect(getComputedStyle(el('strong')).borderTopColor).toBe(border)
      })
    }
  }
})

describe('dimension names that come from the theme', () => {
  it('are those of the current theme, also for the warning about an unknown name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const Tone = rocketstyle()
      .withTheme<{ tones?: Record<string, string> }>()({ name: 'Tone', component: Base })
      .states((t) => Object.fromEntries(Object.entries(t.tones ?? {}).map(([name, color]) => [name, { color }])))
    const theme = signal({ ...breakpoints, tones: { a: 'red' } as Record<string, string> })
    const state = signal('a')
    const { color } = mount(h(PyreonUI, { theme: () => theme() }, h(Tone, { id: 'tone', state: () => state() }, 'x')))
    expect(color('tone')).toBe(RED)
    theme.set({ ...breakpoints, tones: { a: 'red', b: 'blue' } })
    state.set('b')
    expect(color('tone')).toBe(BLUE)
    expect(warn).not.toHaveBeenCalled()
    state.set('c')
    expect(warn.mock.calls.flat()).toEqual(['[Pyreon] Tone: state="c" does not exist. Use one of: a, b.'])
    warn.mockRestore()
  })
})

describe('a css template in a theme', () => {
  it('applies from .theme() and from a dimension, in both modes and with CSS variables', () => {
    for (const cssVariables of [false, true]) {
      for (const [mode, text, border] of [
        ['light', RED, BLACK],
        ['dark', BLUE, WHITE],
      ] as const) {
        init({ cssVariables })
        const Label = rs('TemplateLabel')
          .theme((_theme, pair, css) => ({ extendCss: css`color: ${pair('red', 'blue')};` }))
          .states((_theme, pair, css) => ({
            // The pair comes out of a function, and out of a template in a template.
            fn: { extendCss: css`border-color: ${() => pair('black', 'white')};` },
            deep: { extendCss: css`${css`border-color: ${pair('black', 'white')};`}` },
          }))
          .multiple({ plain: { extendCss: cssTag`border-color: red;` } })
        const { color, el } = mount(
          h(
            PyreonUI,
            { theme: breakpoints, mode },
            h(Label, { id: `base-${mode}` }, 'a'),
            h(Label, { id: `fn-${mode}`, state: 'fn' }, 'b'),
            h(Label, { id: `deep-${mode}`, state: 'deep' }, 'c'),
            h(Label, { id: `plain-${mode}`, multiple: ['plain'] }, 'd'),
          ),
        )
        expect(color(`base-${mode}`)).toBe(text)
        const borderOf = (id: string) => getComputedStyle(el(`${id}-${mode}`)).borderTopColor
        expect([borderOf('fn'), borderOf('deep'), borderOf('plain')]).toEqual([border, border, RED])
      }
    }
  })
})

describe('mode() with responsive values', () => {
  it('takes a map or a list on each side, and a pair for each breakpoint also with CSS variables', () => {
    for (const cssVariables of [false, true]) {
      for (const [mode, text] of [
        ['light', RED],
        ['dark', BLUE],
      ] as const) {
        init({ cssVariables })
        const Each = rs('EachLabel').theme((_theme, pair) => ({ color: { xs: pair('red', 'blue') } }))
        const Whole = rs('WholeLabel').theme((_theme, pair) => ({ color: pair({ xs: 'red' }, { xs: 'blue' }) }))
        const List = rs('ListLabel').theme((_theme, pair) => ({ color: pair(['red'], ['blue']) }))
        const { color } = mount(
          h(
            PyreonUI,
            { theme: breakpoints, mode },
            h(Each, { id: 'each' }, 'a'),
            // One variable cannot hold these; development says so (mode-warnings.test.ts).
            cssVariables ? null : [h(Whole, { id: 'whole' }, 'b'), h(List, { id: 'list' }, 'c')],
          ),
        )
        expect(color('each')).toBe(text)
        if (!cssVariables) expect([color('whole'), color('list')]).toEqual([text, text])
      }
    }
  })
})

describe('inversed', () => {
  // One pair per place a pair can come from: the theme, a dimension, a param, a modifier.
  const defineText = () =>
    rs('InversedText')
      .theme((_theme, mode) => ({ color: mode('black', 'white') }))
      .states((_theme, mode) => ({ on: { backgroundColor: mode('black', 'white') } }))
      .params({ line: (_on: boolean, _theme, mode) => ({ borderColor: mode('black', 'white') }) })
      .modifiers({ out: (_current, _theme, mode) => ({ outlineColor: mode('black', 'white') }) })
      .styles((css) => css`
        color: ${({ $rocketstyle }) => $rocketstyle.color};
        background-color: ${({ $rocketstyle }) => $rocketstyle.backgroundColor};
        border-color: ${({ $rocketstyle }) => $rocketstyle.borderColor};
        outline-color: ${({ $rocketstyle }) => $rocketstyle.outlineColor};
      `)

  for (const cssVariables of [false, true]) {
    it(`flips every pair, and follows a mode change, with cssVariables: ${cssVariables}`, () => {
      init({ cssVariables })
      const mode = signal<'light' | 'dark'>('light')
      const Text = defineText()
      const Inversed = Text.config({ name: 'Inversed', inversed: true })
      const look = { state: 'on', line: true, modifier: 'out' } as const
      const { el } = mount(
        h(
          PyreonUI,
          { theme: breakpoints, mode: () => mode() },
          h(Text, { id: 'plain', ...look }, 'a'),
          h(Inversed, { id: 'inversed', ...look }, 'b'),
        ),
      )
      const colors = (id: string) => {
        const cs = getComputedStyle(el(id))

        return [cs.color, cs.backgroundColor, cs.borderTopColor, cs.outlineColor]
      }
      const all = (color: string) => [color, color, color, color]
      expect([colors('plain'), colors('inversed')]).toEqual([all(BLACK), all(WHITE)])
      mode.set('dark')
      expect([colors('plain'), colors('inversed')]).toEqual([all(WHITE), all(BLACK)])
    })
  }

  it('is turned off again by inversed: false further down the chain', () => {
    const Text = rs('Chain').theme((_theme, mode) => ({ color: mode('black', 'white') }))
    const Back = Text.config({ inversed: true }).config({ inversed: false })
    const { color } = mount(h(PyreonUI, { theme: breakpoints }, h(Back, { id: 'back' }, 'a')))
    expect(color('back')).toBe(BLACK)
  })
})

describe("rocketstyle's own Provider without a PyreonUI", () => {
  const Box = rs('Box').theme({ paddingX: { xs: 16, xxl: 32 }, height: 160 })
  const box = (id: string) => h(Box, { id }, 'text')
  const size = (el: HTMLElement) => [getComputedStyle(el).paddingLeft, getComputedStyle(el).height]

  it('applies responsive values, with the root size PyreonUI uses', () => {
    const { el } = mount([
      h(Provider, { theme: breakpoints }, box('own')),
      h(PyreonUI, { theme: breakpoints }, box('ui')),
      // No breakpoints and no root size: 160 / 16 rem.
      h(Provider, { theme: { accent: 'red' } }, h(rs('Plain').theme({ height: 160 }), { id: 'plain' }, 'x')),
    ])
    expect(size(el('own'))).toEqual(['16px', '160px'])
    expect(size(el('own'))).toEqual(size(el('ui')))
    expect(size(el('plain'))[1]).toBe('160px')
  })

  it('gives its theme to styled() below it, follows a theme change, and keeps the outer theme without one', () => {
    const theme = signal({ rootSize: 16, name: 'one' })
    const Name = () => {
      const read = useThemeAccessor<{ name?: string }>()

      return h('i', { id: 'name' }, () => read().name)
    }
    const { el } = mount(
      h(
        PyreonUI,
        { theme: { rootSize: 16, name: 'outer' } },
        h(Provider, { get theme() { return theme() } }, h(Provider, { mode: 'dark' }, h(Name, null))),
      ),
    )
    expect(el('name').textContent).toBe('one')
    theme.set({ rootSize: 16, name: 'two' })
    expect(el('name').textContent).toBe('two')
  })
})

describe("rocketstyle's own Provider inside a PyreonUI", () => {
  const app = { ...breakpoints, rootSize: 10, sizes: { w: '70px', h: '30px' } }
  const Box = rs('InnerBox').theme({ paddingX: { xs: 16, xxl: 32 }, height: 160 })
  const Plain = styled('section')<{ id: string }>`
    width: ${({ theme }) => (theme as typeof app).sizes.w};
    height: ${({ theme }) => (theme as { extra?: string }).extra ?? '0px'};
  `
  const size = (el: HTMLElement) => [getComputedStyle(el).paddingLeft, getComputedStyle(el).height]

  for (const cssVariables of [false, true]) {
    it(`adds to the theme around it, with cssVariables: ${cssVariables}`, () => {
      init({ cssVariables })
      const { el } = mount(
        h(
          PyreonUI,
          { theme: app },
          h(Box, { id: 'outer' }, 'a'),
          h(Provider, { theme: { accent: 'red', extra: '5px' } }, h(Box, { id: 'part' }, 'b'), h(Plain, { id: 'plain' })),
          h(Provider, { theme: { ...app, accent: 'red' } }, h(Box, { id: 'full' }, 'c'), h(Plain, { id: 'plain-full' })),
        ),
      )
      expect(size(el('part'))).toEqual(size(el('outer')))
      expect(size(el('full'))).toEqual(size(el('outer')))
      const cs = getComputedStyle(el('plain'))
      expect([cs.width, cs.height]).toEqual(['70px', '5px'])
      expect(getComputedStyle(el('plain-full')).width).toBe('70px')

      // With variables, both follow a value that is set on the element.
      for (const id of ['plain', 'plain-full']) el(id).style.setProperty('--px-sizes-w', '90px')
      const width = cssVariables ? '90px' : '70px'
      expect(getComputedStyle(el('plain')).width).toBe(width)
      expect(getComputedStyle(el('plain-full')).width).toBe(width)
    })
  }

  // `accent` of the app is only declared when a PyreonUI is around.
  const Reader = styled('section')<{ id: string }>`
    color: ${({ theme }) => (theme as typeof nested).colors.primary};
    width: ${({ theme }) => (theme as typeof nested).colors.system.base};
    background-color: ${({ theme }) => (theme as { accent?: string }).accent ?? 'transparent'};
  `
  const nested = { ...breakpoints, colors: { primary: 'red', system: { base: '7px' } } }

  for (const cssVariables of [false, true]) {
    it(`keeps nested keys of the outer theme, and the inner of two Providers wins, with cssVariables: ${cssVariables}`, () => {
      init({ cssVariables })
      const Accent = rocketstyle()
        .withTheme<{ accent: string }>()({ name: 'Accent', component: Base })
        .theme((t) => ({ color: t.accent }))
      const both = (id: string) => [h(Reader, { id }), h(Accent, { id: `${id}-rs` }, 'x')]
      const { el, color } = mount([
        h(
          PyreonUI,
          { theme: nested },
          h(Provider, { theme: { colors: { accent: 'blue' } } }, h(Reader, { id: 'deep' })),
          h(Provider, { theme: { accent: 'red' } }, h(Provider, { theme: { accent: 'blue' } }, ...both('two'))),
        ),
        h(Provider, { theme: { ...nested, accent: 'red' } }, h(Provider, { theme: { accent: 'blue' } }, ...both('bare'))),
      ])
      for (const id of ['deep', 'two', 'bare']) expect([color(id), getComputedStyle(el(id)).width]).toEqual([RED, '7px'])
      for (const id of ['two', 'bare']) {
        expect([getComputedStyle(el(id)).backgroundColor, color(`${id}-rs`)]).toEqual([BLUE, BLUE])
      }
    })
  }

  it('merges a theme group that is a module namespace', () => {
    const app = { ...breakpoints, colors }
    for (const cssVariables of [false, true]) {
      init({ cssVariables })
      const { el, color } = mount([
        h(PyreonUI, { theme: app }, h(Provider, { theme: { colors: { accent: 'blue' } } }, h(Reader, { id: 'group' }))),
        h(
          PyreonUI,
          { theme: app },
          h(Provider, { theme: { ...app } }, h(Provider, { theme: { ...app } }, h(Reader, { id: 'spread' }))),
        ),
      ])
      for (const id of ['group', 'spread']) expect([color(id), getComputedStyle(el(id)).width]).toEqual([RED, '7px'])
    }
  })

  it('lets a theme replace a variable of the app without cssVariables', () => {
    const { color } = mount(
      h(
        PyreonUI,
        { theme: { ...nested, colors: { ...nested.colors, primary: 'var(--px-brand, red)' } } },
        h(Provider, { theme: { colors: { primary: 'blue' } } }, h(Reader, { id: 'brand' })),
      ),
    )
    expect(color('brand')).toBe(BLUE)
  })

  it('resolves a theme literal that reads a signal once for all components below', () => {
    const accent = signal('red')
    const Many = rocketstyle()
      .withTheme<{ accent: string }>()({ name: 'Many', component: Base })
      .theme((t) => ({ color: t.accent }))
    let reads = 0
    const { color } = mount(
      h(
        Provider,
        {
          get theme() {
            reads++

            return { ...breakpoints, accent: accent() }
          },
        },
        ...Array.from({ length: 20 }, (_, i) =>
          h(Many, { id: `m${i}` }, 'x'),
        ),
      ),
    )
    const first = reads
    expect(first).toBeLessThan(6)
    accent.set('blue')
    expect([color('m0'), color('m19')]).toEqual([BLUE, BLUE])
    expect(reads - first).toBeLessThan(6)
  })
})

describe('a consumer that returns a dimension value', () => {
  const GRAY = 'rgb(128, 128, 128)'
  const GREEN = 'rgb(0, 128, 0)'
  const Row = rs('Row')
    .config({ provider: true })
    .states({ open: { color: 'black' }, shut: { color: 'red' } })
  const Icon = rs('Icon')
    .states({ idle: { color: 'gray' }, active: { color: 'green' } })
    .config({ consumer: (ctx) => ctx(({ pseudo }) => ({ state: pseudo.hover ? 'active' : 'idle' })) })

  it('styles the child, follows the parent, and gives way to the own prop', () => {
    const { el, color } = mount(
      h(
        PyreonUI,
        { theme: breakpoints },
        h(Row, { id: 'row', state: 'open' }, h(Icon, { id: 'icon' }, 'a'), h(Icon, { id: 'own', state: 'active' }, 'b')),
      ),
    )
    const icon = el('icon')
    expect([color('icon'), color('own')]).toEqual([GRAY, GREEN])
    el('row').dispatchEvent(new MouseEvent('mouseenter'))
    expect([color('icon'), color('own')]).toEqual([GREEN, GREEN])
    el('row').dispatchEvent(new MouseEvent('mouseleave'))
    expect(color('icon')).toBe(GRAY)
    // The class changed in place: hovering never mounts the child again.
    expect(el('icon')).toBe(icon)
  })

  it("follows the parent's own dimension value", () => {
    const Mark = rs('Mark')
      .states({ yes: { color: 'green' }, no: { color: 'gray' } })
      .config({ consumer: (ctx) => ctx<typeof Row>((parent) => ({ state: parent.state === 'open' ? 'yes' : 'no' })) })
    const state = signal<'open' | 'shut'>('open')
    const { color } = mount(
      h(
        PyreonUI,
        { theme: breakpoints },
        h(Row, { id: 'row', state: () => state() }, h(Mark, { id: 'mark' }, 'a')),
      ),
    )
    expect([color('row'), color('mark')]).toEqual([BLACK, GREEN])
    state.set('shut')
    expect([color('row'), color('mark')]).toEqual([RED, GRAY])
  })
})
