// @vitest-environment node
//
// The class of a component names one rule, and the layer is part of that rule:
// the same CSS text in another layer has its own class and its own rule, whichever
// component renders first. `layer-in-key.browser.test.ts` checks the cascade.
import { h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { createSheet, sheet } from '../sheet'
import { styled } from '../styled'

const CSS = 'color: teal;'
const classOf = (html: string): string => /class="([^"]*)"/.exec(html)?.[1] ?? ''

describe('the layer is part of the rule key', () => {
  it.each(['plain first', 'layered first'])('styled(): each layer has its class and its rule, %s', async (order) => {
    // Static and dynamic components, new for each order.
    for (const value of ['teal', () => 'teal']) {
      const Plain = styled('i')`color: ${value};`
      const Low = styled('i', { layer: 'low' })`color: ${value};`
      const High = styled('i', { layer: 'high' })`color: ${value};`
      const components = order === 'plain first' ? [Plain, Low, High] : [High, Low, Plain]

      sheet.reset()
      const { classes, tag } = await runWithRequestContext(async () => {
        const classes = new Map<unknown, string>()
        for (const C of components) classes.set(C, classOf(await renderToString(h(C, null))))

        return { classes, tag: sheet.getStyleTag() }
      })
      const rules = [
        `.${classes.get(Plain)}{${CSS}}`,
        `@layer low{.${classes.get(Low)}{${CSS}}}`,
        `@layer high{.${classes.get(High)}{${CSS}}}`,
      ]
      expect(new Set(classes.values()).size).toBe(3)
      for (const rule of rules) expect(tag).toContain(rule)
      expect(tag.split(CSS)).toHaveLength(4)
    }
  })

  it('sheet.insert(): the order of the calls does not change a class', () => {
    const layers = [undefined, 'low', 'high', 'low.a']
    const names = (list: (string | undefined)[]) => {
      const own = createSheet()
      const classes = new Map(list.map((layer) => [layer, own.insert(CSS, layer)]))

      return layers.map((layer) => classes.get(layer))
    }
    const forward = names(layers)
    expect(new Set(forward).size).toBe(layers.length)
    expect(names([...layers].reverse())).toEqual(forward)
  })

  it.each([undefined, 'base'])('getClassName() and prepare() agree with insert(), sheet layer %s', (layer) => {
    const own = createSheet(layer ? { layer } : {})
    for (const insertLayer of [undefined, 'low', 'base', '']) {
      own.reset()
      const before = own.getClassName(CSS, insertLayer)
      const name = own.insert(CSS, insertLayer)
      expect([before, own.getClassName(CSS, insertLayer)]).toEqual([name, name])
      expect(own.prepare(CSS, insertLayer)).toEqual({ className: name, rules: own.getStyleRules().join('') })
    }
  })

  it('the layer of the sheet and the same layer in the call are one rule', () => {
    const own = createSheet({ layer: 'base' })
    expect(own.insert(CSS, 'base')).toBe(own.insert(CSS))
    expect(own.getStyleRules()).toEqual([`@layer base{.${own.getClassName(CSS)}{${CSS}}}`])
    // An empty layer asks for none.
    expect(own.insert(CSS, '')).toBe(createSheet().insert(CSS))
  })

  it('a rule that was evicted comes back in its own layer', () => {
    const own = createSheet({ maxCacheSize: 2 })
    const plain = own.insert(CSS)
    const low = own.insert(CSS, 'low')
    for (let n = 0; n < 8; n++) own.insert(`top: ${n}px;`)
    expect([own.isLive(plain), own.isLive(low)]).toEqual([false, false])
    own.resetSSRBuffer()
    expect([own.insert(CSS, 'low'), own.insert(CSS)]).toEqual([low, plain])
    expect(own.getStyleRules()).toEqual([`@layer low{.${low}{${CSS}}}`, `.${plain}{${CSS}}`])
  })
})
