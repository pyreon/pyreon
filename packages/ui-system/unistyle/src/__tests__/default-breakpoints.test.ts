/**
 * A value per breakpoint (`{ xs: 'rows', md: 'inline' }`, `['rows', 'inline']`)
 * works under every theme: the breakpoints come from the theme, and from the
 * default set when it has none. The whole map used to reach the styles callback
 * as one value, which put the word `undefined` into the CSS.
 */
import { css } from '@pyreon/styler'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { breakpoints, cpseStyled, enrichTheme, makeItResponsive } from '../index'

const DIRECTION: Record<string, string> = { rows: 'column', inline: 'row' }

const render = (own: Record<string, unknown>, theme?: Record<string, unknown>): string => {
  const result = makeItResponsive({
    key: '$element',
    css,
    styles: ({ theme: t, css: tag }) => tag`
      ${t.direction != null && `flex-direction: ${DIRECTION[t.direction as string]};`}
      ${t.color != null && `color: ${String(t.color)};`}
      ${t.hover != null && `--hover: ${(t.hover as { color: string }).color};`}
    `,
  })({ $element: own, ...(theme && { theme }) })

  return (Array.isArray(result) ? result : [result]).map(String).join('\n').replace(/\s+/g, ' ')
}

const media = (em: number, body: string) => `@media only screen and (min-width: ${em}em) { ${body}`

const WITHOUT: [string, Record<string, unknown> | undefined][] = [
  ['no theme', undefined],
  ['an empty theme', {}],
  ['a theme with a root size only', { rootSize: 16 }],
  ['the same theme as `PyreonUI` hands it on', enrichTheme({ rootSize: 16 })],
  ['a theme with an empty set', enrichTheme({ breakpoints: {}, colors: { primary: 'red' } })],
]

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('a value per breakpoint in a theme without breakpoints', () => {
  for (const [name, theme] of WITHOUT) {
    it(`a map uses the default breakpoints: ${name}`, () => {
      const text = render({ direction: { xs: 'rows', md: 'inline' } }, theme)

      expect(text).not.toContain('undefined')
      expect(text).toContain('flex-direction: column;')
      expect(text).toContain(media(48, 'flex-direction: row;'))
    })

    it(`a list uses them in order: ${name}`, () => {
      const text = render({ direction: ['rows', null, null, 'inline'] }, theme)

      expect(text).not.toContain('undefined')
      expect(text).toContain('flex-direction: column;')
      expect(text).toContain(media(62, 'flex-direction: row;'))
    })
  }

  it('knows every breakpoint of the exported set', () => {
    for (const [name, px] of Object.entries(breakpoints.breakpoints)) {
      const text = render({ color: { [name]: 'red' } }, {})
      expect(text).toContain(px === 0 ? 'color: red;' : media(px / 16, 'color: red;'))
    }
  })

  it('a single value next to it holds from the smallest breakpoint up', () => {
    const text = render({ color: 'red', direction: { md: 'inline' } }, {})

    expect(text.indexOf('color: red;')).toBeLessThan(text.indexOf('@media'))
    expect(text.match(/color: red;/g)).toHaveLength(1)
  })

  it('the root size of the theme counts', () => {
    expect(render({ direction: { xs: 'rows', md: 'inline' } }, { rootSize: 10 })).toContain(
      media(76.8, 'flex-direction: row;'),
    )
  })

  it('a second render with the same theme gives the same result object', () => {
    const own = { direction: { xs: 'rows', md: 'inline' } }
    const run = makeItResponsive({ key: '$element', css, styles: () => css`color: red;` })
    for (const theme of [undefined, { rootSize: 16 }]) {
      const props = { $element: own, ...(theme && { theme }) }
      expect(run(props)).toBe(run(props))
    }
  })
})

describe('what stays as it was', () => {
  it('a theme with breakpoints that nobody enriched uses its own', () => {
    const text = render(
      { direction: { phone: 'rows', desk: 'inline' } },
      { breakpoints: { phone: 0, desk: 800 } },
    )

    expect(text).toContain('flex-direction: column;')
    expect(text).toContain(media(50, 'flex-direction: row;'))
  })

  it('single values give one block without a media query', () => {
    const text = render({ direction: 'inline', color: 'red' }, { rootSize: 16 })

    expect(text).toContain('flex-direction: row;')
    expect(text).not.toContain('@media')
  })

  it('an object that names no breakpoint reaches the callback whole', () => {
    expect(render({ hover: { color: 'blue' } }, { rootSize: 16 })).toContain('--hover: blue;')
  })

  it('`css` of the styler is one value, not a map', () => {
    expect(render({ color: css`red` }, {})).toContain('color: red;')
  })
})

describe('the development warning', () => {
  // The warning is given once for a page, so each test loads the module anew.
  const fresh = async () => (await import('../index')).makeItResponsive

  const run = async (own: Record<string, unknown>, theme: Record<string, unknown>) => {
    const make = await fresh()
    const paint = make({ key: '$element', css, styles: () => css`color: red;` })
    paint({ $element: own, theme })
    paint({ $element: { ...own }, theme: { ...theme } })
  }

  it('names the missing `breakpoints` and the property, once', async () => {
    await run({ color: 'red', direction: { xs: 'rows' } }, { rootSize: 16 })

    expect(warn).toHaveBeenCalledTimes(1)
    const text = String(warn.mock.calls[0]![0])
    expect(text).toMatch(/^\[Pyreon\]/)
    expect(text).toContain('`direction`')
    expect(text).toContain('no `breakpoints`')
    expect(text).toContain('md 768')
  })

  it('says nothing about single values or a theme with breakpoints', async () => {
    await run({ direction: 'rows' }, { rootSize: 16 })
    await run({ direction: { xs: 'rows' } }, { breakpoints: { xs: 0 } })

    expect(warn).not.toHaveBeenCalled()
  })

  it('says nothing in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    await run({ direction: { xs: 'rows' } }, { rootSize: 16 })

    expect(warn).not.toHaveBeenCalled()
  })
})

describe('cpseStyled', () => {
  it('has the same default breakpoints, `xxl` included', () => {
    const Box = cpseStyled('div') as unknown as (props: Record<string, unknown>) => { props: { style: object } }

    for (const own of [undefined, {}]) {
      const vnode = Box({ styles: { padding: { xs: 8, xxl: 32 } }, breakpoints: own })
      expect(Object.values(vnode.props.style)).toEqual(['0.5rem', '2rem'])
    }
  })
})
