/**
 * The shared URL-guard table (`@pyreon/test-utils/url-guard-cases`) through
 * both of head's renderers. The elements' own renderers run the same table in
 * runtime-dom's `url-guard.test.ts`.
 */
import { HANDLER_NAME_CASES, URL_VALUE_CASES } from '@pyreon/test-utils/url-guard-cases'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeadContextValue, HeadTag } from '../context'
import { syncDom } from '../dom'
import { serializeHead } from '../serialize'

const tagOf = (tag: string, props: Record<string, unknown>): HeadTag => ({ tag, props, key: `${tag}:1` }) as unknown as HeadTag

const attrIn = (html: string, attr: string): string | null => {
  const match = new RegExp(`\\s${attr}="([^"]*)"`, 'i').exec(html)

  return match === null ? null : (match[1] as string).replaceAll('&amp;', '&')
}

const onServer = (tag: HeadTag, attr: string): string | null => attrIn(serializeHead([tag]), attr)

const inDocument = (tag: HeadTag, attr: string): string | null => {
  syncDom({
    resolve: () => [tag],
    resolveTitleTemplate: () => undefined,
    resolveHtmlAttrs: () => ({}),
    resolveBodyAttrs: () => ({}),
  } as unknown as HeadContextValue)

  return (document.head.querySelector(tag.tag) as Element).getAttribute(attr)
}

describe('head tags go through the shared URL guard', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    document.head.innerHTML = ''
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  for (const { name, make, written } of URL_VALUE_CASES) {
    it(name, () => {
      for (const write of [onServer, inDocument]) {
        const { value, conversions } = make()
        // `rel` keeps happy-dom from loading anything.
        expect(write(tagOf('link', { rel: 'x', href: value }), 'href'), write.name).toBe(written)
        if (conversions !== null) expect(conversions(), `${write.name}, conversions`).toBe(1)
      }
    })
  }

  for (const { name, written } of HANDLER_NAME_CASES) {
    it(`${name} is ${written ? 'an ordinary attribute' : 'never written'}`, () => {
      const attr = name.toLowerCase()
      expect(onServer(tagOf('meta', { [name]: 'x' }), attr)).toBe(written ? 'x' : null)
      // happy-dom's <meta> defines `onclick` and not `onload`; Chromium has both.
      if (attr !== 'onload') expect(inDocument(tagOf('meta', { [name]: 'x' }), attr)).toBe(written ? 'x' : null)
    })
  }
})
