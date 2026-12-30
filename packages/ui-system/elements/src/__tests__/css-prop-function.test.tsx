// @vitest-environment node
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { css, sheet } from '@pyreon/styler'
import { PyreonUI } from '@pyreon/ui-core'
import { beforeEach, describe, expect, it } from 'vitest'
import { Element, Text } from '../index'

const theme = { rootSize: 16, breakpoints: { xs: 0, md: 768 }, colors: { primary: 'tomato' } }

const primary = (p: Record<string, unknown>) => (p.theme as typeof theme).colors.primary

const styles = async (node: ReturnType<typeof h>): Promise<string> => {
  await renderToString(h(PyreonUI, { theme }, node))
  return sheet.getStyleTag()
}

describe('a function in the CSS that an instance is given', () => {
  beforeEach(() => sheet.reset())

  it.each([
    [
      'a template',
      css`
        color: ${primary};
      `,
    ],
    ['a callback', (tag: typeof css) => tag`color: ${primary};`],
  ])('%s: is called with the props of the element', async (_, value) => {
    expect(await styles(h(Element, { css: value as never }, 'a'))).toContain('color: tomato')
    expect(await styles(h(Text, { css: value as never }, 'a'))).toContain('color: tomato')
  })

  it('also with a layout per breakpoint beside it', async () => {
    const out = await styles(
      h(
        Element,
        {
          contentDirection: ['rows', 'inline'],
          css: css`
            color: ${primary};
          ` as never,
        },
        'a',
      ),
    )
    expect(out).toContain('color: tomato')
    expect(out).not.toContain('=>')
    expect(out).toContain('min-width: 48em')
  })
})
