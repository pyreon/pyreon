// @vitest-environment node
/** The pages of `window-hooks-hydration.cases.ts`, rendered where there is no browser. */
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { htmlOf, PAGES, pageOf } from './window-hooks-hydration.cases'

describe('what a server sends for a hook that reads the browser', () => {
  it.each(Object.entries(PAGES))('%s', async (_name, page) => {
    expect(await renderToString(h(pageOf(page), null))).toBe(htmlOf(page))
  })
})
