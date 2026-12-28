/** The theme that `<Provider>` of rocketstyle hands to the styler: its own one over the one around it. */
import { h, mergeProps, popContext, provide, useContext } from '@pyreon/core'
import { getContextStackLength, runWithHooks } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { ThemeContext } from '@pyreon/styler'
import { init } from '@pyreon/ui-core'
import '@pyreon/unistyle'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Provider, { type TProvider } from '../context/context'

type AnyTheme = Record<string, any>

/** The theme the styler sees below a `<Provider {...props}>` in a component whose theme is `outer`. */
function themeBelow(props: Omit<TProvider, 'children' | 'provider'>, outer?: AnyTheme): () => AnyTheme {
  let read!: () => AnyTheme
  runWithHooks(() => {
    if (outer) provide(ThemeContext, () => outer as never)
    Provider(
      mergeProps(props as Partial<TProvider>, {
        children: h('i', null),
        provider: () => {
          read = useContext(ThemeContext) as () => AnyTheme

          return null
        },
      }) as TProvider,
    )

    return null
  }, {})

  return read
}

afterEach(() => {
  // No component scope is around the direct call, so its contexts stay on the stack.
  while (getContextStackLength() > 0) popContext()
  init({ cssVariables: false })
  vi.restoreAllMocks()
})

describe('the theme below a Provider', () => {
  const outer = { rootSize: 10, breakpoints: { xs: 0, wide: 900 }, color: { text: 'black', accent: 'red' } }

  it('is the one around it when the Provider has none', () => {
    expect(themeBelow({}, outer)()).toBe(outer)
    expect(themeBelow({ theme: {} as never }, outer)()).toBe(outer)
  })

  it('is the own one when there is none around it', () => {
    expect(themeBelow({ theme: { color: { text: 'blue' } } as never })().color).toEqual({ text: 'blue' })
  })

  it('is the own one over the one around it, key by key at every depth', () => {
    const theme = themeBelow({ theme: { color: { accent: 'green' }, gap: 4 } as never }, outer)()

    expect(theme).toMatchObject({ color: { text: 'black', accent: 'green' }, gap: 4 })
    expect(outer.color.accent).toBe('red')
  })

  it('has the breakpoints of the Provider as one set, or those around it', () => {
    expect(themeBelow({ theme: { rootSize: 20 } as never }, outer)().breakpoints).toEqual(outer.breakpoints)
    expect(themeBelow({ theme: { breakpoints: { xs: 0, sm: 500 } } as never }, outer)().breakpoints).toEqual({ xs: 0, sm: 500 })
  })

  it('follows its own theme', () => {
    const accent = signal('green')
    const read = themeBelow(
      {
        get theme() {
          return { color: { accent: accent() } } as never
        },
      },
      outer,
    )
    expect(read().color.accent).toBe('green')
    accent.set('blue')
    expect(read().color).toEqual({ text: 'black', accent: 'blue' })
  })
})

describe('with CSS variables', () => {
  beforeEach(() => init({ cssVariables: true }))

  it('a variable of the theme around it stays: a PyreonUI declares it', () => {
    const outer = { breakpoints: { xs: 0 }, color: { accent: 'var(--px-color-accent)', plain: 'red' } }

    expect(themeBelow({ theme: { color: { accent: 'green', plain: 'blue', own: 'white' } } as never }, outer)().color).toEqual({
      accent: 'var(--px-color-accent)',
      plain: 'blue',
      own: 'white',
    })
  })

  it('says once that the mode of a Provider does not switch pairs', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    themeBelow({ theme: { gap: 1 } as never })
    expect(warn).not.toHaveBeenCalled()

    themeBelow({ mode: 'dark' })
    themeBelow({ inversed: true })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(/^\[Pyreon\] <Provider mode> of rocketstyle does not switch mode\(\) pairs/)
  })
})
