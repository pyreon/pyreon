// @vitest-environment happy-dom
/**
 * `hydrateIslands(registry, { root })` (#4371): a standalone island (one with
 * no app around it, as on an islands-only page) hydrates as its own root, so a
 * component inside it that reads context (a theme) finds no provider. `root`
 * is the app's answer: a component that wraps every island in its providers.
 *
 * It is loaded once, with the first island that hydrates (a page with no
 * islands never downloads it), and it must render only its children, so the
 * island still ADOPTS its server HTML.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createContext, Fragment, h, provide, useContext } from '@pyreon/core'
import { _IslandIds } from '@pyreon/core/internal'
import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateIslands, hydrateIslandsAuto } from '../client'

const Theme = createContext<string>('none')

function ThemeRoot(props: { children?: VNodeChild }) {
  provide(Theme, 'dark')
  return props.children ?? null
}

function Themed() {
  return h('b', { 'data-testid': 'themed' }, `theme:${useContext(Theme)}`)
}

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 5))
  expect(cond()).toBe(true)
}

const marker = (html: string) => {
  const el = document.createElement('pyreon-island')
  el.setAttribute('data-component', 'Themed')
  el.setAttribute('data-props', '{}')
  el.setAttribute('data-hydrate', 'load')
  el.innerHTML = html
  document.body.appendChild(el)

  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('hydrateIslands — root', () => {
  it('wraps the island in the root, so its components read the root context', async () => {
    const el = marker('<b data-testid="themed">theme:dark</b>')
    const cleanup = hydrateIslands(
      { Themed: async () => ({ default: Themed }) },
      {
        root: async () => ({ default: ThemeRoot }),
      },
    )
    await until(() => el.hasAttribute('data-island-hydrated'))
    expect(el.textContent).toBe('theme:dark')
    cleanup()
  })

  it('the island adopts its server HTML through the root (same element, not rebuilt)', async () => {
    const el = marker('<b data-testid="themed">theme:dark</b>')
    const serverNode = el.firstChild
    const cleanup = hydrateIslands(
      { Themed: async () => ({ default: Themed }) },
      {
        root: async () => ({ default: ThemeRoot }),
      },
    )
    await until(() => el.hasAttribute('data-island-hydrated'))
    expect(el.firstChild).toBe(serverNode)
    cleanup()
  })

  // On the server nothing stands around an island, so the browser must not count
  // what the root adds when it looks for the range of an async component (#5483).
  describe.each<[string, ComponentFn<{ children?: VNodeChild }>]>([
    ['returns its children', ThemeRoot],
    ['renders a component around them', (props) => h(ThemeRoot, null, props.children)],
  ])('below a root that %s', (_name, Root) => {
    const hydrated = async (onServer: ComponentFn, inBrowser: ComponentFn) => {
      // What `island()` renders inside its marker.
      const ids = { prefix: 'pyreon-i1-' }
      const el = marker(await renderToString(h(_IslandIds, ids, h(onServer, null))))
      el.setAttribute('data-id-prefix', ids.prefix)
      const button = el.querySelector('b')
      const cleanup = hydrateIslands(
        { Themed: async () => ({ default: inBrowser }) },
        { root: async () => ({ default: Root as ComponentFn }) },
      )
      await until(() => el.hasAttribute('data-island-hydrated'))
      await new Promise((r) => setTimeout(r, 5))

      return { el, button, cleanup }
    }

    it('an async island works', async () => {
      const clicked: string[] = []
      const Async = (async () => {
        const theme = useContext(Theme)
        await Promise.resolve()

        return h('b', { onClick: () => clicked.push(theme) }, 'go')
      }) as unknown as ComponentFn
      const { el, button, cleanup } = await hydrated(Async, Async)
      button?.click()
      expect(el.querySelector('b')).toBe(button)
      expect(clicked).toEqual(['dark'])
      cleanup()
    })

    it('what only the server renders goes and is reported, and the island behind it keeps its elements', async () => {
      const Notice = (async () => h('i', null, 'server')) as unknown as ComponentFn
      const page = (First: ComponentFn, onClick?: () => void) => () =>
        h(Fragment, null, h(First, null), h('b', { onClick }, 'go'))
      let clicks = 0
      const mismatches: unknown[] = []
      const stopReports = onHydrationMismatch(({ expected, actual }) => void mismatches.push([expected, actual]))
      const { el, button, cleanup } = await hydrated(
        page(Notice),
        page(
          () => null,
          () => clicks++,
        ),
      )
      stopReports()
      button?.click()
      expect(el.querySelector('b')).toBe(button)
      expect(el.textContent).toBe('go')
      expect(mismatches).toEqual([['', 'i']])
      expect(clicks).toBe(1)
      cleanup()
    })
  })

  it('without a root the island has no provider (the case the option exists for)', async () => {
    const el = marker('<b data-testid="themed">theme:none</b>')
    const cleanup = hydrateIslands({ Themed: async () => ({ default: Themed }) })
    await until(() => el.hasAttribute('data-island-hydrated'))
    expect(el.textContent).toBe('theme:none')
    cleanup()
  })

  it('loads the root once for any number of islands, and not at all with no islands', async () => {
    let loads = 0
    const root = async () => {
      loads++
      return { default: ThemeRoot }
    }
    hydrateIslands({ Themed: async () => ({ default: Themed }) }, { root })()
    expect(loads).toBe(0)

    const a = marker('<b data-testid="themed">theme:dark</b>')
    const b = marker('<b data-testid="themed">theme:dark</b>')
    const cleanup = hydrateIslands({ Themed: async () => ({ default: Themed }) }, { root })
    await until(
      () => a.hasAttribute('data-island-hydrated') && b.hasAttribute('data-island-hydrated'),
    )
    expect(loads).toBe(1)
    cleanup()
  })

  it('hydrateIslandsAuto forwards the root', async () => {
    const el = marker('<b data-testid="themed">theme:dark</b>')
    const cleanup = hydrateIslandsAuto(
      {
        __pyreonIslandRegistry: { Themed: async () => ({ default: Themed }) },
        __pyreonIslandsEnabled: true,
      },
      { root: async () => ({ default: ThemeRoot }) },
    )
    await until(() => el.hasAttribute('data-island-hydrated'))
    expect(el.textContent).toBe('theme:dark')
    cleanup()
  })
})
