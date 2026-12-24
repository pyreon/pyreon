/**
 * An islands-only page of an app with `zero({ i18n })`, hydrated in real
 * Chromium. The server rendered the islands under `LocaleRoot` in the URL's
 * locale; no router and no routes module run in the browser, so the island
 * root provides that locale. Without it an island read the browser's language
 * over the server's HTML, and `useLocale()` was `'en'` on every page. Here
 * the app has an `islandRoot` of its own, which reads that locale. The
 * `zero-islands-only` e2e suite covers a built page with its server HTML.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createContext, h, provide, useContext, useLocaleSource } from '@pyreon/core'
import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClientLazy } from '../client-lazy'
import { routeLocale } from '../i18n-routing'
import { _registerI18nConfig } from '../internal'

const Inner = createContext('none')
const startUrl = window.location.href

const Label: ComponentFn = () => {
  const source = useLocaleSource()

  return h('p', { 'data-testid': 'label' }, () => `${source?.locale?.()}|${routeLocale()}|${useContext(Inner)}`)
}

/** The app's own island root, which reads the provided locale. */
function AppRoot(props: { children?: VNodeChild }) {
  provide(Inner, `inner:${useLocaleSource()?.locale?.()}`)

  return props.children ?? null
}

let marker: HTMLMetaElement
let container: HTMLElement

function serverPage(path: string, text: string): void {
  window.history.replaceState(null, '', path)
  marker = document.createElement('meta')
  marker.name = 'pyreon-hydrate'
  marker.content = 'islands'
  document.head.appendChild(marker)
  container = document.createElement('div')
  container.id = 'app'
  container.innerHTML = `<pyreon-island data-component="Label" data-props="{}" data-hydrate="load"><p data-testid="label">${text}</p></pyreon-island>`
  document.body.appendChild(container)
}

function start(islandRoot: () => Promise<ComponentFn>) {
  return startClientLazy({
    routes: async () => ({ routes: [] }),
    islands: { __pyreonIslandRegistry: { Label: async () => ({ default: Label }) }, __pyreonIslandsEnabled: true },
    islandRoot,
  })
}

beforeEach(() => {
  vi.stubGlobal('__ZERO_I18N__', { locales: ['en', 'de', 'ar'], defaultLocale: 'en' })
})

afterEach(() => {
  vi.unstubAllGlobals()
  _registerI18nConfig(undefined)
  window.history.replaceState(null, '', startUrl)
  container.remove()
  marker.remove()
})

describe('islands-only page with zero({ i18n })', () => {
  it.each([
    ['/ar/about', 'ar'],
    ['/about', 'en'],
    ['/xx/about', 'en'],
  ])('%s: the island adopts the server HTML in the locale of the URL', async (path, locale) => {
    const text = `${locale}|${locale}|inner:${locale}`
    serverPage(path, text)
    const serverLabel = container.querySelector('[data-testid="label"]')
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    const cleanup = start(async () => AppRoot)
    try {
      await expect.poll(() => container.querySelector('pyreon-island')!.hasAttribute('data-island-hydrated')).toBe(true)
      const label = container.querySelector('[data-testid="label"]')!
      expect(label).toBe(serverLabel)
      expect(label.textContent).toBe(text)
      expect(mismatches).toEqual([])
    } finally {
      off()
      cleanup()
    }
  })
})
