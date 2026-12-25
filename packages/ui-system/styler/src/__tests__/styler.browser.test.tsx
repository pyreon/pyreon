/** @jsxImportSource @pyreon/core */
import { _rp, h, provide } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { css } from '../css'
import { keyframes } from '../keyframes'
import { sheet } from '../sheet'
import { styled } from '../styled'
import { ThemeContext, useThemeAccessor } from '../theme-context'
import { TestThemeProvider } from './index'

// Real-Chromium smoke for @pyreon/styler.
//
// happy-dom approximates a stylesheet but does NOT compute actual
// styles — `getComputedStyle(el).color` returns empty in happy-dom for
// rules in the injected stylesheet. These tests assert real cascade
// behavior in Chromium: the generated class is applied AND the browser
// resolves the rule to the expected computed style.
//
// What the suite locks in:
//   1. `styled('div')` produces a VNode that mounts to a real div with
//      the generated class applied.
//   2. The CSS rule reaches `document.head` and Chromium computes the
//      style as authored.
//   3. Reactive interpolations update computed styles when the signal
//      changes (via the same reactive cascade as static text).
//   4. Different tags (div, span, button) produce distinct elements
//      with the same class infrastructure.
//   5. `keyframes` template returns an animation name and the rule is
//      registered so the animation can fire.

describe('@pyreon/styler in real browser', () => {
  afterEach(() => {
    // Don't remove the styler <style> element — sheet is a singleton
    // with `this.sheet` bound to that element; removing detaches the
    // sheet object and breaks subsequent insertRule calls. Cache is
    // independent and safe to clear.
    sheet.clearCache()
  })

  it('sheet.clearAll() keeps `keyframes`: an animation goes on, and one can start afterwards', () => {
    const move = keyframes`from { margin-left: 100px; } to { margin-left: 300px; }`
    const css = `${move} 10s linear -5s paused`
    const { container, unmount } = mountInBrowser([h('i', { style: { animation: css } }), h('b', {})])
    const [running, later] = Array.from(container.children) as HTMLElement[]
    const animation = running!.getAnimations()[0]
    expect(getComputedStyle(running!).marginLeft).toBe('200px')
    sheet.clearAll()
    later!.style.animation = css
    expect(getComputedStyle(running!).marginLeft).toBe('200px')
    expect(running!.getAnimations()).toEqual([animation])
    expect(getComputedStyle(later!).marginLeft).toBe('200px')
    // The same definition again, as when its module runs a second time: still one rule.
    const count = sheet.ruleCountForTest()
    expect(String(keyframes`from { margin-left: 100px; } to { margin-left: 300px; }`)).toBe(move.name)
    expect(sheet.ruleCountForTest()).toBe(count)
    unmount()
  })

  it('mounts a styled div with the generated class applied to the DOM', () => {
    const Box = styled('div')`
      display: flex;
      color: rgb(255, 0, 0);
    `
    const { container, unmount } = mountInBrowser(h(Box, { id: 'box' }))
    const el = container.querySelector<HTMLDivElement>('#box')
    expect(el).not.toBeNull()
    expect(el?.tagName.toLowerCase()).toBe('div')
    expect(el?.className).toMatch(/^pyr-/)
    unmount()
  })

  it('Chromium computes the authored style — real cascade, not just class application', () => {
    const Red = styled('div')`
      color: rgb(255, 0, 0);
      padding: 12px;
    `
    const { container, unmount } = mountInBrowser(h(Red, { id: 'r' }))
    const el = container.querySelector<HTMLElement>('#r')!
    const cs = getComputedStyle(el)
    expect(cs.color).toBe('rgb(255, 0, 0)')
    expect(cs.padding).toBe('12px')
    unmount()
  })

  it('function interpolation resolves per-render against props (dynamic path)', () => {
    const Dynamic = styled('div')<{ $tone: string }>`
      color: ${(p) => p.$tone};
    `
    const a = mountInBrowser(h(Dynamic, { id: 'a', $tone: 'rgb(0, 128, 0)' }))
    const b = mountInBrowser(h(Dynamic, { id: 'b', $tone: 'rgb(0, 0, 255)' }))
    expect(getComputedStyle(a.container.querySelector<HTMLElement>('#a')!).color).toBe(
      'rgb(0, 128, 0)',
    )
    expect(getComputedStyle(b.container.querySelector<HTMLElement>('#b')!).color).toBe(
      'rgb(0, 0, 255)',
    )
    a.unmount()
    b.unmount()
  })

  it('different tags produce distinct elements (div, span, button)', () => {
    const D = styled('div')`color: red;`
    const S = styled('span')`color: green;`
    const B = styled('button')`color: blue;`
    const { container, unmount } = mountInBrowser(
      h('div', null, h(D, { id: 'd' }), h(S, { id: 's' }), h(B, { id: 'b' })),
    )
    expect(container.querySelector('#d')?.tagName.toLowerCase()).toBe('div')
    expect(container.querySelector('#s')?.tagName.toLowerCase()).toBe('span')
    expect(container.querySelector('#b')?.tagName.toLowerCase()).toBe('button')
    unmount()
  })

  it('a provided ThemeContext injects a theme readable by themed components', () => {
    const Themed = styled('div')`
      color: ${(p: { theme: { color: string } }) => p.theme.color};
    `
    const { container, unmount } = mountInBrowser(
      h(TestThemeProvider, { theme: { color: 'rgb(128, 0, 128)' } }, h(Themed, { id: 't' })),
    )
    const el = container.querySelector<HTMLElement>('#t')!
    expect(getComputedStyle(el).color).toBe('rgb(128, 0, 128)')
    unmount()
  })

  it('a provided ThemeContext follows a LATER theme prop change (reactive accessor, no remount)', async () => {
    // A consumer tracking the theme through the reactive context — the
    // `useThemeAccessor()` contract (effects/computeds/accessors).
    const Consumer = () => {
      const t = useThemeAccessor<{ color: string }>()
      return h('div', { id: 'rt', style: () => `color: ${t().color}` }, () => t().color)
    }
    const theme = signal({ color: 'rgb(128, 0, 128)' })
    // `_rp` is exactly what the compiler emits for `<TestThemeProvider theme={theme()}>`;
    // the mount pipeline turns it into a getter-backed prop.
    const { container, unmount } = mountInBrowser(
      h(TestThemeProvider, { theme: _rp(() => theme()) as never }, h(Consumer, null)),
    )
    const el = container.querySelector<HTMLElement>('#rt')!
    expect(el.textContent).toBe('rgb(128, 0, 128)')
    expect(getComputedStyle(el).color).toBe('rgb(128, 0, 128)')
    theme.set({ color: 'rgb(0, 128, 0)' })
    await flush()
    // Same element (no remount), new theme value.
    expect(container.querySelector('#rt')).toBe(el)
    expect(el.textContent).toBe('rgb(0, 128, 0)')
    expect(getComputedStyle(el).color).toBe('rgb(0, 128, 0)')
    unmount()
  })

  it('keyframes registers an animation name usable in styled rules', () => {
    const fadeIn = keyframes`
      from { opacity: 0; }
      to { opacity: 1; }
    `
    const name = String(fadeIn)
    expect(name).toMatch(/^pyr-kf-/)

    const Animated = styled('div')`
      opacity: 1;
      animation: ${name} 50ms forwards;
    `
    const { container, unmount } = mountInBrowser(h(Animated, { id: 'a' }))
    const el = container.querySelector<HTMLElement>('#a')!
    // animation-name is the resolved animation token (Chromium normalizes).
    const cs = getComputedStyle(el)
    expect(cs.animationName).toContain(name)
    unmount()
  })

  it('css`...` lazy CSSResult interpolates into styled() and Chromium computes the rule', () => {
    // CSSResult is lazy — toString() / nested interpolation triggers
    // resolution. This test asserts a standalone css`` block flows
    // through styled() and reaches the cascade in real Chromium.
    const accent = css`
      color: rgb(123, 200, 50);
      font-weight: 700;
    `
    const Styled = styled('div')`
      ${accent}
      padding: 4px;
    `
    const { container, unmount } = mountInBrowser(h(Styled, { id: 'c' }))
    const el = container.querySelector<HTMLElement>('#c')!
    const cs = getComputedStyle(el)
    expect(cs.color).toBe('rgb(123, 200, 50)')
    expect(cs.fontWeight).toBe('700')
    expect(cs.padding).toBe('4px')
    unmount()
  })

  it('dynamic styled component resolves theme at mount time (static context)', () => {
    // ThemeContext is static — components read the theme once at setup.
    // Theme switching works via mode signal re-rendering the component tree,
    // not via reactive context + per-component effects. This test verifies
    // the static-read contract: component gets the theme provided at mount.
    const theme = { color: 'rgb(200, 0, 0)' }

    const Themed = styled('div')`
      color: ${(p: Record<string, any>) => p.theme?.color};
    `

    const Provider = (props: { children?: unknown }) => {
      provide(ThemeContext, () => theme)
      return props.children as never
    }

    const { container, unmount } = mountInBrowser(
      h(Provider, null, h(Themed, { id: 't' })),
    )
    const el = container.querySelector<HTMLElement>('#t')!
    expect(getComputedStyle(el).color).toBe('rgb(200, 0, 0)')
    unmount()
  })

  it('writes its CSS rules to a real <style> element under document.head', () => {
    const X = styled('div')`background-color: rgb(10, 20, 30);`
    const { unmount } = mountInBrowser(h(X, { id: 'x' }))
    // Chromium accepts inserted CSS rules — the injected sheet exists
    // and the rule is queryable via document.styleSheets.
    let found = false
    for (const s of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(s.cssRules ?? [])) {
          if (rule.cssText.includes('rgb(10, 20, 30)')) {
            found = true
            break
          }
        }
      } catch {
        // cross-origin sheets throw — ignore
      }
      if (found) break
    }
    expect(found).toBe(true)
    unmount()
  })

  // ── innerRef → ref alias ────────────────────────────────────────────
  // `@pyreon/elements` Element supports `innerRef`; `styled()` historically
  // only honored `ref`, so `<Styled innerRef={fn}>` silently dropped the ref
  // (the callback never fired → e.g. a virtualizer's scroll element was never
  // captured → empty list). styled() now aliases innerRef→ref.

  it('innerRef on a STATIC styled component delivers the DOM node', () => {
    const Box = styled('div')`
      color: rgb(0, 0, 0);
    `
    let captured: Element | null = null
    const { container, unmount } = mountInBrowser(
      h(Box, { id: 'sref', innerRef: (el: Element | null) => (captured = el) }),
    )
    const el = container.querySelector<HTMLDivElement>('#sref')
    expect(el).not.toBeNull()
    // The callback fired with the real mounted DOM node — not dropped.
    expect(captured).toBe(el)
    unmount()
  })

  it('innerRef on a DYNAMIC styled component delivers the DOM node', () => {
    const Box = styled('div')<{ $tone: string }>`
      color: ${(p) => p.$tone};
    `
    let captured: Element | null = null
    const { container, unmount } = mountInBrowser(
      h(Box, {
        id: 'dref',
        $tone: 'rgb(0, 128, 0)',
        innerRef: (el: Element | null) => (captured = el),
      }),
    )
    const el = container.querySelector<HTMLDivElement>('#dref')
    expect(captured).toBe(el)
    // The dynamic class path still applies — alias doesn't disturb resolution.
    expect(el?.className).toMatch(/^pyr-/)
    unmount()
  })

  it('explicit ref wins over innerRef (ref fires, innerRef ignored)', () => {
    const Box = styled('div')`
      color: rgb(0, 0, 0);
    `
    let refEl: Element | null = null
    let innerEl: Element | null = null
    const { container, unmount } = mountInBrowser(
      h(Box, {
        id: 'both',
        ref: (el: Element | null) => (refEl = el),
        innerRef: (el: Element | null) => (innerEl = el),
      }),
    )
    const el = container.querySelector<HTMLDivElement>('#both')
    expect(refEl).toBe(el)
    expect(innerEl).toBeNull()
    unmount()
  })

  it('innerRef is NOT forwarded to the DOM as an attribute', () => {
    const Box = styled('div')`
      color: rgb(0, 0, 0);
    `
    const { container, unmount } = mountInBrowser(
      h(Box, { id: 'noattr', innerRef: () => {} }),
    )
    const el = container.querySelector<HTMLDivElement>('#noattr')!
    expect(el.hasAttribute('innerref')).toBe(false)
    expect(el.hasAttribute('innerRef')).toBe(false)
    unmount()
  })

  it('a component keeps its class when the one around it has the same CSS for a while', () => {
    const styles = { own: { css: 'color: rgb(201, 11, 21);' }, same: { css: 'color: rgb(11, 21, 201);' } }
    const state = signal<keyof typeof styles>('own')
    const Inner = styled('i', { layer: 'elements' })`color: rgb(11, 21, 201);`
    const Outer = styled(Inner, { layer: 'rocketstyle' })`${(p) => (p.$rocketstyle as { css: string }).css}`

    const { container, unmount } = mountInBrowser(h(Outer, { $rocketstyle: () => styles[state()] }))
    const el = query(container, 'i')
    const read = () => [[...el.classList].sort(), getComputedStyle(el).color]
    const before = read()
    expect(before[1]).toBe('rgb(201, 11, 21)')

    state.set('same')
    expect(getComputedStyle(el).color).toBe('rgb(11, 21, 201)')
    state.set('own')
    expect(read()).toEqual(before)
    unmount()
  })
})

// ─── insertGlobal release-audit locks (real @layer engine) ──────────────────
//
// Chromium supports @layer, so `supportsLayer` is TRUE here — this exercises
// the MODERN path that happy-dom structurally cannot (its insertRule rejects
// @layer, so the flatten fallback runs there instead).
describe('insertGlobal — @layer statement + string-aware splitting (real Chromium)', () => {
  it('keeps a `@layer a, b;` ordering statement live — declared order beats source order', () => {
    // Statement declares pyrOrdA THEN pyrOrdB → B has higher priority.
    // The blocks are authored in the OPPOSITE source order (B first): a
    // splitter that swallows the statement (pre-fix) leaves first-USE
    // order [B, A] → A's red wins. With the statement live, [A, B] → B's
    // green wins. This is the user-visible cascade-order corruption the
    // brace-only splitter caused in EVERY browser.
    sheet.insertGlobal(
      '@layer pyrOrdA, pyrOrdB;' +
        '@layer pyrOrdB{.pyr-ord-probe{color:rgb(0, 128, 0)}}' +
        '@layer pyrOrdA{.pyr-ord-probe{color:rgb(255, 0, 0)}}',
    )
    const el = document.createElement('div')
    el.className = 'pyr-ord-probe'
    document.body.appendChild(el)
    expect(getComputedStyle(el).color).toBe('rgb(0, 128, 0)')
    el.remove()
  })

  it('a `}` inside a quoted url keeps ALL declarations AND the sibling rule (string-aware split)', () => {
    // Pre-fix the brace counter split mid-string: the first slice was
    // garbage, the depth counter went negative, and the SIBLING rule after
    // it was silently lost too.
    sheet.insertGlobal(
      '.pyr-strbrace-probe{background-image:url("a}b.png");color:rgb(0, 0, 255)}' +
        '.pyr-strbrace-sib{color:rgb(255, 0, 255)}',
    )
    const el = document.createElement('div')
    el.className = 'pyr-strbrace-probe'
    const sib = document.createElement('div')
    sib.className = 'pyr-strbrace-sib'
    document.body.appendChild(el)
    document.body.appendChild(sib)
    expect(getComputedStyle(el).color).toBe('rgb(0, 0, 255)')
    expect(getComputedStyle(sib).color).toBe('rgb(255, 0, 255)')
    el.remove()
    sib.remove()
  })
})

describe('sheet eviction keeps used rules styled (real Chromium)', () => {
  let seq = 0
  const overflowSheet = async (): Promise<void> => {
    for (let i = 0; i < 10_010; i++) sheet.insert(`--browser-evict-fill-${seq++}: ${i};`)
    await Promise.resolve()
  }

  it('a mounted element keeps its computed style through eviction', async () => {
    const Box = styled('div')`
      color: ${(p: { $element: { c: string } }) => p.$element.c};
    `
    const { container, unmount } = mountInBrowser(h(Box as never, { $element: { c: 'rgb(1, 99, 2)' } }))
    const el = container.firstElementChild as HTMLElement
    await overflowSheet()
    expect(getComputedStyle(el).color).toBe('rgb(1, 99, 2)')
    unmount()
  })

  it('a remount from the class cache after eviction is styled again', async () => {
    const Box = styled('div')`
      color: ${(p: { $element: { c: string } }) => p.$element.c};
    `
    const bundle = { c: 'rgb(3, 98, 4)' }
    mountInBrowser(h(Box as never, { $element: bundle })).unmount()
    await overflowSheet()
    const { container, unmount } = mountInBrowser(h(Box as never, { $element: bundle }))
    expect(getComputedStyle(container.firstElementChild as HTMLElement).color).toBe('rgb(3, 98, 4)')
    unmount()
  })
})
