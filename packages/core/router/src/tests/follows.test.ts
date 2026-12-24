/**
 * Every prop of `<RouterView>` and `<RouterProvider>` follows a value that changes after
 * mount: the page then looks like a page mounted with the new value
 * (`@pyreon/test-utils/follows`). `<Link>` has its own file.
 */
import { h } from '@pyreon/core'
import type { Samples } from '@pyreon/test-utils/follows'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { clearRouteAnnouncer } from '../announcer'
import type { RouterProviderProps, RouterViewProps } from '../index'
import { createRouter, RouterProvider, RouterView } from '../index'

const routes = ['/a', '/b'].map((path) => ({ path, component: () => h('p', null, path) }))

type Named<Props> = { [Name in keyof Props as string extends Name ? never : Name]: Props[Name] }

const at = (url: string) => createRouter({ routes, mode: 'memory', url })

const view: Samples<Named<RouterViewProps>> = {
  router: 'read when the view is mounted',
  announceRouteChanges: {
    values: [true, false],
    probe: async () => {
      await shown!.push('/b')
      await new Promise((resolve) => setTimeout(resolve, 40))
      return document.querySelector('[data-pyreon-route-announcer]')?.textContent ?? 'nothing said'
    },
  },
}

let shown: ReturnType<typeof createRouter> | undefined

it('<RouterView> follows every prop', async () => {
  const findings = await follows(RouterView, view, {
    around: (content) => {
      clearRouteAnnouncer()
      shown = at('/a')
      return h(RouterProvider, { router: shown }, content)
    },
  })
  expect(summary(findings)).toEqual([])
})

const provider: Samples<Named<RouterProviderProps>> = {
  router: 'read when the provider is mounted: it belongs to the app',
  children: ['one', 'two'],
}

it('<RouterProvider> follows every prop', async () => {
  expect(summary(await follows(RouterProvider, provider, { props: { router: at('/a') } }))).toEqual(
    [],
  )
})
