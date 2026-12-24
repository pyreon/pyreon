/**
 * A hook that reads the browser (window size, scroll position, online state) on
 * a page the server rendered with another value: it was a hydration mismatch,
 * and in dev an overlay over the page. What the page shows is taken over as the
 * server sent it, and put right before the browser paints. The component itself
 * has the real value from its first read, as on a page mounted in the browser.
 *
 * Real Chromium: happy-dom has no layout, no scrolling and no safe area.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cdp } from 'vitest/browser'
import { useWindowScroll } from '../useWindowScroll'
import { htmlOf, PAGES, pageOf } from './window-hooks-hydration.cases'

interface DevTools {
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>
}

const devTools = (): DevTools => cdp() as unknown as DevTools

/** What the page shows once it has the browser's values. */
const inTheBrowser: Record<string, () => string> = {
  useWindowResize: () => `${window.innerWidth} x ${window.innerHeight}`,
  useBreakpoint: () => 'large',
  useWindowScroll: () => 'scrolled 300',
  useOnline: () => 'offline',
  useDocumentVisibility: () => 'hidden',
  useAppState: () => 'background',
  useScreenOrientation: () => 'landscape',
  useSafeArea: () => 'top 44',
  useDeviceInfo: () => `${screen.width} at ${devicePixelRatio}`,
}

/** Chromium can do all that the `supported()` pages ask for. */
const realOf = (name: string): string => inTheBrowser[name]?.() ?? 'yes'

let host: HTMLDivElement
let spacer: HTMLDivElement

beforeEach(async () => {
  host = document.createElement('div')
  spacer = document.createElement('div')
  spacer.style.height = '5000px'
  // Without scroll anchoring: the page must stay at 300 when the test puts content above it.
  document.documentElement.style.setProperty('overflow-anchor', 'none')
  document.body.append(host, spacer)
  window.scrollTo(0, 300)
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  // Not in every Chromium: the system has to offer them.
  Object.defineProperty(navigator, 'share', { configurable: true, value: () => Promise.resolve() })
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: {} })
  await devTools().send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 44 } })
})

afterEach(async () => {
  Reflect.deleteProperty(navigator, 'onLine')
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'bluetooth')
  await devTools().send('Emulation.setSafeAreaInsetsOverride', { insets: {} })
  host.remove()
  spacer.remove()
  document.documentElement.style.removeProperty('overflow-anchor')
  window.scrollTo(0, 0)
})

const shown = (): string => host.querySelector('p')?.textContent ?? 'no page'

describe.each(Object.entries(PAGES))('%s', (name, page) => {
  it('hydrates the page of the server without a mismatch, and shows the real value before the browser paints', async () => {
    const real = realOf(name)
    expect(real).not.toBe(page.server)
    host.innerHTML = htmlOf(page)
    const sent = host.querySelector('p')
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((mismatch) => mismatches.push(mismatch))
    let first = ''
    const dispose = hydrateRoot(host, h(pageOf(page, (text) => (first = text)), null))
    off()

    expect(mismatches).toEqual([])
    expect(first).toBe(real)
    let isPainted = false
    requestAnimationFrame(() => (isPainted = true))
    await Promise.resolve()

    expect(isPainted).toBe(false)
    expect(shown()).toBe(real)
    expect(host.querySelector('p')).toBe(sent)
    dispose()
  })

  it('has the real value at its first read on a page mounted in the browser', () => {
    let first = ''
    const dispose = mount(h(pageOf(page, (text) => (first = text)), null), host)

    expect(first).toBe(realOf(name))
    expect(shown()).toBe(first)
    dispose()
  })
})

it('a page at the top differs in nothing, so a mistake in the same text is reported', () => {
  window.scrollTo(0, 0)
  host.innerHTML = '<p>of the server 0</p>'
  const mismatches: unknown[] = []
  const off = onHydrationMismatch(({ expected }) => mismatches.push(expected))
  const Page = (): VNodeChild => {
    const { position } = useWindowScroll()

    return h('p', null, () => `of the browser ${position().y}`)
  }
  const dispose = hydrateRoot(host, h(Page, null))
  off()
  dispose()
  expect(mismatches).toEqual(['of the browser 0'])
})
