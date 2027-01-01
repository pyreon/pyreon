/** @jsxImportSource @pyreon/core */
import { type ComponentFn, h, useColorMode } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { hydrateIslands } from '../client'

// Real Chromium: an island that hydrates long after the page has turned to the
// mode of the visitor. Its HTML has the mode of the server, so it starts with
// that one, and the rest of the page does not run again for it.

const root = document.documentElement

afterEach(() => {
  root.style.colorScheme = ''
  document.body.replaceChildren()
})

it('an island that hydrates when it is seen starts in the server mode, then has the one of the page', async () => {
  // What the script in the head of the page leaves.
  root.style.colorScheme = 'dark'
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch((m) => void mismatches.push(m))
  let pageRuns = 0
  const Page: ComponentFn = () => {
    const mode = useColorMode()

    return h('p', null, () => {
      pageRuns++

      return mode()
    })
  }
  const host = document.createElement('main')
  host.innerHTML = '<p>light</p>'
  document.body.append(host)
  const dispose = hydrateRoot(host, h(Page, null))
  await Promise.resolve()
  expect(host.textContent).toBe('dark')
  expect(pageRuns).toBe(2)

  const island = document.createElement('pyreon-island')
  island.setAttribute('data-component', 'Sign')
  island.setAttribute('data-props', '{}')
  island.setAttribute('data-hydrate', 'visible')
  island.style.display = 'block'
  island.style.marginTop = '300vh'
  island.innerHTML = '<b class="light">light</b><input name="q">'
  document.body.append(island)
  const text = island.querySelector('b')!
  const input = island.querySelector('input')!
  const seen: string[] = []
  const Sign: ComponentFn = () => {
    const mode = useColorMode()

    return [
      h('b', { class: () => mode() }, () => {
        seen.push(mode())

        return mode()
      }),
      h('input', { name: 'q' }),
    ]
  }
  hydrateIslands({ Sign: () => Promise.resolve({ default: Sign }) })
  await new Promise((done) => requestAnimationFrame(done))
  expect(seen).toEqual([])
  island.scrollIntoView()
  await vi.waitFor(() => expect(text.textContent).toBe('dark'))
  expect(seen).toEqual(['light', 'dark'])
  expect(text.className).toBe('dark')
  expect(island.querySelector('b')).toBe(text)
  expect(island.querySelector('input')).toBe(input)
  expect(mismatches).toEqual([])
  expect(pageRuns).toBe(2)
  stop()
  dispose()
})
