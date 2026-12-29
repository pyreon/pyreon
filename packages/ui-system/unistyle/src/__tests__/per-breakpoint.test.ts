import { type CSSResult, css, resolve } from '@pyreon/styler'
import { describe, expect, it, vi } from 'vitest'
import { enrichTheme } from '../enrichTheme'
import { createMediaQueries, makeItResponsive } from '../responsive'
import { canReset, propertyName } from '../responsive/resets'
import extendCss from '../styles/extendCss'
import { value } from '../units'

const theme = {
  ...enrichTheme({ rootSize: 16, breakpoints: { xs: 0, md: 768 } }),
  colors: { primary: 'tomato' },
}

/** What the engine writes for an element with these props. */
const write = (result: unknown, props: Record<string, unknown> = { theme }): string =>
  resolve(['', ''] as unknown as TemplateStringsArray, [result as CSSResult], props)
    .replace(/\s+/g, ' ')
    .trim()

type Box = { width?: unknown; color?: unknown; extra?: unknown }

const box = ({ theme: t, css: tag }: { theme: Box; css: typeof css }) => tag`
  width: ${t.width as string};
  ${extendCss(t.extra as string)};
`

const boxOf = (props: Box) =>
  makeItResponsive({ key: '$box', css, styles: box as never })({ theme, $box: props } as never)

describe('a function in the CSS of a component with breakpoints', () => {
  const primary = (p: { theme: typeof theme }) => p.theme.colors.primary

  it.each([
    [
      'in a css template',
      css`
        color: ${primary as never};
      `,
    ],
    ['in a callback', (tag: typeof css) => tag`color: ${primary as never};`],
    [
      'in a template inside a list',
      css`
        ${[
          css`
            color: ${primary as never};
          `,
        ]}
      `,
    ],
  ])('%s is called with the props of the element', (_, extra) => {
    const text = write(boxOf({ width: ['1px', '2px'], extra }))
    expect(text).toContain('color: tomato;')
    expect(text).toContain('width: 1px;')
    expect(text).toMatch(/min-width: 48em\) \{ width: 2px; color: tomato;/)
  })

  it('text and templates without one still go through the delta step', () => {
    for (const extra of [
      'color: red;',
      css`
        color: ${'red'};
      `,
    ]) {
      const text = write(boxOf({ width: ['1px', '2px'], extra }))
      expect(text.match(/color: red/g)).toHaveLength(1)
    }
  })

  it('a template that contains itself ends', () => {
    const loop = css`
      color: red;
      ${[] as never}
    `
    ;(loop.values[0] as unknown[]).push(loop)
    expect(Array.isArray(boxOf({ width: ['1px', '2px'], extra: loop }))).toBe(true)
  })
})

describe('two components that are given one theme object', () => {
  const shared = { color: ['red', 'blue'] }
  const of = (name: string) =>
    makeItResponsive({
      key: '$box',
      css,
      styles: (({ theme: t, css: tag }: { theme: Box; css: typeof css }) =>
        tag`${name}: ${t.color as string};`) as never,
    })

  it('each write their own CSS', () => {
    const a = write(of('color')({ theme, $box: shared } as never))
    const b = write(of('fill')({ theme, $box: shared } as never))
    expect(a).toContain('color: red;')
    expect(b).toContain('fill: red;')
    expect(b).not.toContain('color:')
  })

  it('and each their own fill-in of the missing breakpoints', () => {
    const styles = (({ theme: t, css: tag }: { theme: Box; css: typeof css }) =>
      tag`width: ${t.width as string}; color: ${t.color as string};`) as never
    const one = { width: ['1px', '2px'], color: 'red' }
    const render = (normalize: boolean) =>
      write(
        makeItResponsive({ key: '$box', css, styles, normalize })({ theme, $box: one } as never),
      )
    expect(render(true)).toMatch(/48em\) \{ width: 2px;; \}|48em\) \{ width: 2px;/)
    expect(render(false)).not.toBe(render(true))
  })

  it('one component still renders a theme object once', () => {
    const styles = vi.fn(box)
    const render = makeItResponsive({ key: '$box', css, styles: styles as never })
    const one = { width: ['1px', '2px'] }
    const first = render({ theme, $box: one } as never)
    expect(render({ theme, $box: one } as never)).toBe(first)
    expect(styles).toHaveBeenCalledTimes(2)
  })
})

describe('createMediaQueries without a root size', () => {
  it('counts with 16px', () => {
    const media = createMediaQueries({ breakpoints: { xs: 0, md: 768 }, css })
    expect(write(media.md`color: red;`)).toContain('(min-width: 48em)')
  })
})

describe('value() writes the unit it is asked for', () => {
  it.each([
    [32, 'rem', '2rem'],
    [32, 'em', '2em'],
    ['32px', 'em', '2em'],
    [32, 'px', '32px'],
    [50, '%', '50%'],
    [10, 'vw', '10vw'],
    ['2ch', 'em', '2ch'],
    [0, '%', 0],
  ] as const)('%s in %s → %s', (input, unit, expected) => {
    expect(value(input, 16, unit)).toBe(expected)
  })
})

const resets = (a: string, b: string): boolean => canReset(propertyName(a), propertyName(b))

describe('canReset', () => {
  it('answers the same after more names than it remembers', () => {
    expect(resets('background', 'background-size')).toBe(true)
    for (let i = 0; i < 2100; i++) expect(resets(`made-up${i}`, 'color')).toBe(false)
    expect(resets('background', 'background-size')).toBe(true)
    expect(resets('color', 'background-color')).toBe(false)
  })

  it('knows that a side can be named in two ways', () => {
    expect(resets('margin-inline-start', 'margin-left')).toBe(true)
    expect(resets('margin-top', 'margin-left')).toBe(false)
    expect(resets('all', 'color')).toBe(true)
  })
})
