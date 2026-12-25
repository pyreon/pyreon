// @vitest-environment node
import { h, useContext } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { sheet, ThemeContext } from '@pyreon/styler'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { init } from '../config'
import { PyreonUI } from '../PyreonUI'

// REAL SSR proof for cssVariables mode (node env — `typeof document` is
// undefined, so the styler sheet runs its SSR buffer):
//   1. Var-leaf theme values land in the rendered HTML as var() strings.
//   2. getStyleTag() carries the injected :root block — the same surface
//      SSG prerenders and streaming's first flush read.
//   3. The ROOT provider emits NO wrapper server-side — its mode rides
//      `:root` (`<html>` stamp + the pre-paint script), so SSR output is
//      a clean passthrough. A NESTED provider DOES emit the scoped wrapper.

const theme = { rootSize: 16, breakpoints: { xs: 0 }, spacing: { small: 8 } }

function Probe() {
  const getTheme = useContext(ThemeContext) as () => Record<string, any>
  return h('i', { id: 'probe' }, String(getTheme().spacing.small))
}

afterEach(() => {
  init({ cssVariables: false })
  sheet.clearCache()
})

describe('PyreonUI cssVariables — SSR', () => {
  it('root: var leaves in HTML + :root block in getStyleTag, NO wrapper', async () => {
    init({ cssVariables: true })
    const html = await renderToString(h(PyreonUI, { theme, mode: 'dark' } as any, h(Probe, null)))
    // var-leaf theme values reach the rendered HTML
    expect(html).toContain('var(--px-spacing-small)')
    // root emits no scoped wrapper — its mode rides :root (html stamp + script)
    expect(html).not.toContain('<div')

    const tag = sheet.getStyleTag()
    expect(tag).toContain('--px-spacing-small: 0.5rem')
  })

  it('nested provider DOES emit the scoped mode wrapper server-side', async () => {
    init({ cssVariables: true })
    const html = await renderToString(
      h(
        PyreonUI,
        { theme, mode: 'light' } as any,
        h(PyreonUI, { inversed: true } as any, h(Probe, null)),
      ),
    )
    // the nested provider's wrapper carries the resolved (inverted) mode; its
    // layout comes from the class, because a strict CSP blocks a style attribute
    expect(html).toMatch(/^<div class="pyr-\w+" data-theme="dark">/)
    expect(html).not.toContain('style=')
    const name = /class="(pyr-\w+)"/.exec(html)![1]
    expect(sheet.getStyleTag()).toMatch(new RegExp(`\\.${name}\\{\\s*display: contents !important;?\\s*\\}`))
  })

  it('nested theme: one rule for its class, the :root block stays the outer one', async () => {
    init({ cssVariables: true })
    const inner = { ...theme, spacing: { small: 24 }, font: { body: '"A & B", serif' } }
    const nested = () => h(PyreonUI, { theme: structuredClone(inner) }, h(Probe, null))
    const render = () =>
      runWithRequestContext(async () => [
        await renderToString(h(PyreonUI, { theme }, h(Probe, null), nested(), nested())),
        sheet.getStyleTag(),
      ])
    // The second request reuses the class and must still ship its rule.
    for (const [html, tag] of [await render(), await render()]) {
      const classes = [...html!.matchAll(/<div class="(pyr-\w+)"/g)].map((m) => m[1])
      expect(classes).toHaveLength(2)
      expect(classes[0]).toBe(classes[1])
      expect(html).not.toContain('style=')

      expect(/:root \{[^}]*\}/.exec(tag!)![0]).toContain('--px-spacing-small: 0.5rem')
      const rules = tag!.split('--px-spacing-small: 1.5rem')
      expect(rules).toHaveLength(2)
      expect(rules[0]).toContain(`.${classes[0]}{`)
      expect(tag).toContain('--px-font-body: "A & B", serif')
    }
  })

  it('nested theme: its rule ends with the request', async () => {
    init({ cssVariables: true })
    const before = sheet.cacheSize
    for (const small of [21, 22, 23]) {
      const tag = await runWithRequestContext(async () => {
        await renderToString(
          h(PyreonUI, { theme }, h(PyreonUI, { theme: { ...theme, spacing: { small } } }, h(Probe, null))),
        )

        return sheet.getStyleTag()
      })
      expect(tag.match(/\.pyr-\w+\{\s*display: contents/g)).toHaveLength(1)
      expect(tag).toContain(`--px-spacing-small: ${small / 16}rem`)
    }
    expect(sheet.cacheSize).toBe(before)
  })

  it('nested theme: the next request takes the known class and still has the rule', async () => {
    init({ cssVariables: true })
    const hold = vi.spyOn(sheet, 'hold')
    const own = { ...theme, spacing: { small: 40 } }
    const page = () =>
      runWithRequestContext(async () => {
        await renderToString(h(PyreonUI, { theme }, h(PyreonUI, { theme: own }, h('i', null))))

        return sheet.getStyleTag()
      })
    const [first, second] = [await page(), await page()]
    const { className } = hold.mock.results[0]!.value as { className: string }
    // The text of the variables is long, so it is hashed once for each theme.
    expect(hold.mock.calls.map(([, known]) => known)).toEqual([undefined, className])
    expect(first).toContain(`.${className}{`)
    expect(second).toBe(first)
    hold.mockRestore()
  })

  it('nested theme in a later flush: its rule comes with it', async () => {
    init({ cssVariables: true })
    await runWithRequestContext(async () => {
      await renderToString(h(PyreonUI, { theme }, h(Probe, null)))
      sheet.flushSSRPending()
      const html = await renderToString(
        h(PyreonUI, { theme }, h(PyreonUI, { theme: { ...theme, spacing: { small: 24 } } })),
      )
      const name = /class="(pyr-\w+)"/.exec(html)![1]
      const flush = sheet.flushSSRPending()
      expect(flush).toContain(`.${name}{`)
      expect(flush).toContain('--px-spacing-small: 1.5rem')
    })
  })

  it('the variables are on the page also when no component reads the theme', async () => {
    init({ cssVariables: true })
    const tag = await runWithRequestContext(async () => {
      await renderToString(h(PyreonUI, { theme }, h('i', null)))

      return sheet.getStyleTag()
    })
    expect(tag).toContain('--px-spacing-small: 0.5rem')
  })

  it('root: no children → passthrough returns nothing (children ?? null)', async () => {
    init({ cssVariables: true })
    // Root cssVariables provider with NO children — the `props.children ?? null`
    // fallback returns null, so the rendered HTML carries no wrapper + no body.
    const html = await renderToString(h(PyreonUI, { theme, mode: 'dark' } as any))
    expect(html).not.toContain('<div')
    expect(html.trim()).toBe('')
  })

  it('nested: no children → scoped wrapper with empty body (children ?? null)', async () => {
    init({ cssVariables: true })
    // Nested cssVariables provider with NO children — the wrapper div renders
    // with `props.children ?? null` (empty body) but still carries the mode attr.
    const html = await renderToString(
      h(PyreonUI, { theme, mode: 'light' } as any, h(PyreonUI, { inversed: true } as any)),
    )
    expect(html).toMatch(/^<div class="pyr-\w+" data-theme="dark"><\/div>$/)
  })

  it('each request carries exactly ITS theme\'s :root block, emitted first', async () => {
    init({ cssVariables: true })
    // Per-request scope (what renderPage / the streaming handler use). The
    // block used to be injected through the append-only, text-keyed
    // `injectRules`, which kept one `bundle-<whole :root text>` entry per
    // distinct theme in the process-lifetime rule map.
    const render = (small: number) =>
      runWithRequestContext(async () => {
        await renderToString(
          h(PyreonUI, { theme: { ...theme, spacing: { small } } } as any, h(Probe, null)),
        )

        return sheet.getStyleTag()
      })
    for (const small of [8, 24, 8]) {
      const tag = await render(small)
      const blocks = tag.match(/:root \{/g) ?? []
      expect(blocks.length).toBe(1)
      expect(tag).toContain(`--px-spacing-small: ${small / 16}rem`)
      expect(tag.indexOf(':root')).toBe(tag.indexOf('>') + 1)
    }
  })

  it('streaming: the :root block leads the first flush and is not re-sent unchanged', async () => {
    init({ cssVariables: true })
    await runWithRequestContext(async () => {
      await renderToString(h(PyreonUI, { theme } as any, h(Probe, null)))
      const first = sheet.flushSSRPending()
      expect(first.startsWith(':root {')).toBe(true)
      expect(sheet.flushSSRPending()).toBe('')
    })
  })

  it('flag off: no wrapper, literal theme values (control)', async () => {
    const html = await renderToString(h(PyreonUI, { theme, mode: 'dark' } as any, h(Probe, null)))
    expect(html).not.toContain('data-theme')
    expect(html).not.toContain('<div')
    expect(html).toContain('>8<')
  })
})
