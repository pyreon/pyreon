/** The head of a static page while one of its islands runs, in a real document (#5546). All cases: `island-head.test.ts`. */
import { h } from '@pyreon/core'
import { HeadProvider, useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateIslands } from '../client'

const html = document.documentElement
const counted = window as unknown as { __runs?: number | undefined }
// pyreon-lint-disable-next-line pyreon/prefer-request-context -- this file runs in the browser only
const theme = signal('light')

const Island = () => {
  useHead(() => ({
    meta: [{ name: 'keywords', content: 'news' }],
    script: [{ key: 'count', children: 'window.__runs = (window.__runs ?? 0) + 1' }],
    htmlAttrs: { class: theme(), 'data-theme': theme() },
  }))

  return h('b', null, 'news')
}

let end: (() => void) | undefined

afterEach(() => {
  end?.()
  for (const el of document.querySelectorAll('[data-pyreon-head], pyreon-island, .spacer')) el.remove()
  for (const { name } of [...html.attributes]) html.removeAttribute(name)
  counted.__runs = undefined
  theme.set('light')
})

describe('an island with a HeadProvider on a static page', () => {
  it.each(['load', 'visible'])('started on %s leaves the head of the page', async (strategy) => {
    // What the server wrote for the page and for its island.
    document.head.append(
      document.createRange().createContextualFragment(
        '<meta name="description" content="All we sell" data-pyreon-head="meta:description">' +
          '<link rel="canonical" href="https://shop.test/" data-pyreon-head="link-canonical">' +
          '<meta name="keywords" content="news" data-pyreon-head="meta:keywords">' +
          '<script data-pyreon-head="key:script:count">window.__runs = (window.__runs ?? 0) + 1</script>',
      ),
    )
    for (const [name, value] of Object.entries({
      lang: 'cs',
      class: 'base light',
      'data-theme': 'light',
      'data-pyreon-head-attrs': 'lang,class,data-theme',
      'data-pyreon-head-class': 'light',
    })) {
      html.setAttribute(name, value)
    }
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="spacer" style="height: 5000px"></div><pyreon-island data-component="News" data-props="{}" data-hydrate="${strategy}" data-id-prefix="pyreon-i1-"><b>news</b></pyreon-island>`,
    )
    const sent = [...document.head.querySelectorAll('[data-pyreon-head]')]
    expect(sent).toHaveLength(4)
    expect(counted.__runs).toBe(1)

    end = hydrateIslands({ News: () => Promise.resolve(() => h(HeadProvider, null, h(Island, null))) })
    const island = document.querySelector('pyreon-island')!
    if (strategy === 'visible') island.scrollIntoView()
    await expect.poll(() => island.hasAttribute('data-island-hydrated')).toBe(true)
    expect(sent.map((el) => el.isConnected)).toEqual([true, true, true, true])
    expect(counted.__runs).toBe(1)

    theme.set('dark')
    expect([html.lang, html.className, html.dataset.theme]).toEqual(['cs', 'base dark', 'dark'])

    end()
    end = undefined
    expect(sent.map((el) => el.isConnected)).toEqual([true, true, false, false])
    expect([html.lang, html.className, html.dataset.theme]).toEqual(['cs', 'base', undefined])
    // Nothing of the island is left. `light` was the only class name that a head had added.
    expect(html.getAttributeNames().sort()).toEqual(['class', 'data-pyreon-head-attrs', 'lang'])
  })
})
