// @vitest-environment node
import { type ComponentFn, h, type VNode } from '@pyreon/core'
import { renderToStream, renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { beforeAll, describe, expect, it } from 'vitest'
import { createSheet, sheet } from '../sheet'
import { styled } from '../styled'
import { earlier, loadLater, page, plain } from './styled-over-styled.fixture'
import { SSR_CSS, SSR_HTML } from './styled-over-styled.server'

const render = () =>
  runWithRequestContext(async () => {
    const html = await renderToString(page())
    const tag = sheet.getStyleTag()

    return { html, css: tag.slice(tag.indexOf('>') + 1, tag.lastIndexOf('</style>')), styles: sheet.getStyles() }
  })

const stream = async (): Promise<string> => {
  let out = ''
  const reader = renderToStream(page()).pipeThrough(new TextDecoderStream()).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) out += part.value

  return out
}

/** The generated classes of each element. */
const classes = (html: string): Record<string, string[]> =>
  Object.fromEntries(
    [...html.matchAll(/<\w+ class="([^"]+)" id="(\w+)"/g)].map(([, names, id]) => [id, (names as string).match(/pyr-\w+/g) ?? []]),
  )

beforeAll(async () => {
  await runWithRequestContext(() => renderToString(earlier()))
  loadLater()
})

describe('styled(Base) on the server', () => {
  it('has one class for each level, and the rule of the outer one comes later', async () => {
    const { html, css, styles } = await render()
    // The CSS of the component that a plain one renders depends on a prop, so its rule comes last.
    const { overPlainLive: _overPlainLive, ...names } = classes(html)
    expect([names.base, names.bigger, names.overPlain].map((of) => of?.length)).toEqual([1, 3, 2])
    for (const text of [css, styles, await stream()]) {
      for (const [id, of] of Object.entries(names)) {
        const places = of.map((name) => text.indexOf(`.${name}{`))
        expect(places, id).not.toContain(-1)
        expect(places, id).toEqual(places.toSorted((a, b) => a - b))
      }
    }
  })

  it('keeps the rule of each component in the layer it asks for', async () => {
    const Base = styled('i', { layer: 'elements' })`top: 1px;`
    const Outer = styled(styled(Base)`top: 2px;`, { layer: 'rocketstyle' })`top: 3px;`
    const { html, css } = await runWithRequestContext(async () => ({
      html: await renderToString(h(Outer, null)),
      css: sheet.getStyles(),
    }))
    const [base, middle, outer] = html.match(/pyr-\w+/g) ?? []
    expect(css).toContain(`@layer elements{.${base}{top: 1px;}}.${middle}{top: 2px;}@layer rocketstyle{.${outer}{top: 3px;}}`)
  })

  it('a component with the CSS of an earlier one does not move its rule', async () => {
    const First = styled('i')`top: 2px;`
    const Outer = styled(plain(First))`top: 3px;`
    const Same = styled('b')`top: 2px;`
    const css = await runWithRequestContext(async () => {
      await renderToString(h('p', null, h(Same, null), h(Outer, null)))

      return sheet.getStyles()
    })
    expect(css.match(/top: \dpx/g)).toEqual(['top: 2px', 'top: 3px'])
  })

  it('a page that has only the later of two equal components keeps the place of the first', async () => {
    const [, Middle, Same] = [7, 8, 7].map((n) => styled('i')`bottom: ${n}px;`) as [ComponentFn, ComponentFn, ComponentFn]
    const css = await runWithRequestContext(async () => {
      await renderToString(h('p', null, h(Same, null), h(Middle, null)))

      return sheet.getStyles()
    })
    expect(css.match(/bottom: \dpx/g)).toEqual(['bottom: 7px', 'bottom: 8px'])
  })

  it('a definition gives its place to a rule that an earlier request wrote', async () => {
    const Live = styled('i')`right: ${(p) => p.$right as string};`
    const Over = styled(Live)`right: ${(p) => p.$over as string};`
    const rules = (node: VNode) =>
      runWithRequestContext(async () => {
        await renderToString(node)

        return sheet.getStyles().match(/right: \dpx/g)
      })
    await rules(h(Live, { $right: '1px' }))
    // A module that loads later has the CSS of both levels.
    const Same = styled(styled('i')`right: 1px;`)`right: 2px;`
    expect(await rules(h(Over, { $right: '1px', $over: '2px' }))).toEqual(['right: 1px', 'right: 2px'])
    expect(await rules(h(Same, null))).toEqual(['right: 1px', 'right: 2px'])
  })

  it('a stream sends each part in that order, and keeps the parts apart', async () => {
    const First = styled('i')`top: 4px;`
    const Outer = styled(plain(First))`top: 5px;`
    const Third = styled(plain(Outer))`top: 6px;`
    const Live = styled('i')`top: ${(p) => p.$top as string};`
    await runWithRequestContext(async () => {
      const send = async (node: VNode) => {
        await renderToString(node)

        return sheet.flushSSRPending().match(/top: \dpx/g)
      }
      expect(await send(h('p', null, h(Live, { $top: '7px' }), h(Outer, null)))).toEqual(['top: 4px', 'top: 5px', 'top: 7px'])
      expect(await send(h('p', null, h(Live, { $top: '8px' }), h(Third, null)))).toEqual(['top: 6px', 'top: 8px'])
      expect(await send(h(Third, null))).toBeNull()
      // The whole page is the parts one after the other.
      expect(sheet.getStyles().match(/top: \dpx/g)).toEqual([4, 5, 7, 6, 8].map((n) => `top: ${n}px`))
    })
  })

  it('keyframes come first, and a static global style at its place among the components', async () => {
    const own = createSheet()
    const [first, third] = [own.insert('top: 1px;', undefined, false), own.insert('top: 3px;', undefined, false)]
    own.insertGlobal('i{top: 2px;}', true, 2)
    own.insertGlobal('i{top: 4px;}', true, 4)
    // The same CSS defined again keeps the place of the first definition.
    own.insertGlobal('i{top: 2px;}', true, 9)
    own.insertKeyframes('pyr-kf-turn', 'to{top: 0px;}')
    const use = () => {
      own.insertGlobal('i{top: 5px;}')
      own.markUsed(third, 3)
      own.markUsed(first, 1)
    }
    const inOrder = [0, 1, 2, 3, 4, 5].map((n) => `top: ${n}px`)
    await runWithRequestContext(async () => {
      use()
      expect(own.getStyles().match(/top: \dpx/g)).toEqual(inOrder)
      expect(own.flushSSRPending().match(/top: \dpx/g)).toEqual(inOrder)
      // What is sent is not sent again, and a global style of a later module follows.
      expect(own.flushSSRPending()).toBe('')
      own.insertGlobal('i{top: 6px;}', true, 6)
      expect(own.flushSSRPending()).toBe('i{top: 6px;}')
    })
    // Without a request too.
    use()
    expect(own.getStyles().match(/top: \dpx/g)).toEqual(inOrder)
  })

  it('a second request has the same rules in the same order', async () => {
    expect(await render()).toEqual(await render())
  })

  it('matches the page the Chromium test hydrates', async () => {
    const { html, css } = await render()
    // On drift, update styled-over-styled.server.ts to:
    expect(html, 'SSR_HTML').toBe(SSR_HTML)
    expect(css, 'SSR_CSS').toBe(SSR_CSS)
  })
})
