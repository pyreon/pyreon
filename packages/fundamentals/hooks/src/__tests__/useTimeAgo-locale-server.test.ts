// @vitest-environment node
import { h } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { localeCases, page } from './useTimeAgo-locale.cases'

const text = async (Page: Parameters<Parameters<typeof localeCases>[0]>[0]) =>
  (await renderToString(h(Page, null))).replace(/<[^>]*>/g, '')

describe('useTimeAgo and the locale source, on the server', () => {
  it('runs in the server environment', () => {
    expect(isServer).toBe(true)
  })

  localeCases(text)

  it('requests at the same time each get their own language', async () => {
    const all = ['de', 'fr', 'de', 'en'].map((locale) => text(page([10_000], () => locale)))
    expect(await Promise.all(all)).toEqual(['vor 10 Sekunden|', 'il y a 10 secondes|', 'vor 10 Sekunden|', '10 seconds ago|'])
  })
})
