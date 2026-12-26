/** @jsxImportSource @pyreon/core */
/**
 * A layout value per breakpoint in an app whose theme has no `breakpoints`:
 * the default set applies. The rule used to say `flex-direction: undefined`,
 * so the element was a row on every screen.
 */
import type { VNodeChild } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { PyreonUI } from '@pyreon/ui-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Element } from '../Element'

const Box = (props: { contentDirection: unknown }) => (
  <Element data-id="box" contentDirection={props.contentDirection as { xs: 'rows'; md: 'inline' }}>
    Hello
  </Element>
)

const APPS: [string, (child: VNodeChild) => VNodeChild][] = [
  ['no provider', (child) => child],
  ['a theme with a root size only', (child) => <PyreonUI theme={{ rootSize: 16 }}>{child}</PyreonUI>],
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a value per breakpoint without breakpoints in the theme', () => {
  for (const [name, app] of APPS) {
    for (const [form, value] of [
      ['a map', { xs: 'rows', md: 'inline' }],
      ['a list', ['rows', null, 'inline']],
    ] as [string, unknown][]) {
      it(`${form}, ${name}`, async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const { container, unmount } = mountInBrowser(app(<Box contentDirection={value} />))
        const direction = () =>
          getComputedStyle(container.querySelector('[data-id="box"]')!).flexDirection

        await page.viewport(400, 700)
        expect(direction()).toBe('column')
        await page.viewport(1024, 700)
        expect(direction()).toBe('row')
        unmount()
      })
    }
  }
})
