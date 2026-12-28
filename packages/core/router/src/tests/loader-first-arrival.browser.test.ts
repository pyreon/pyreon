import { h } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { createRouter, RouterProvider, RouterView, useLoaderData } from '../index'

// The first page of an app without a server: its loader runs by itself, or in the navigation the app starts with.
for (const start of ['by itself', 'replace()'] as const) {
  for (const errorComponent of [undefined, () => h('p', null, 'Loader error')]) {
    it(`renders the first loader result without a pending component (${start}, error fallback: ${!!errorComponent})`, async () => {
      let resolve!: (data: { title: string }) => void
      const data = new Promise<{ title: string }>((done) => { resolve = done })
      const loader = vi.fn(() => data)
      const router = createRouter({
        mode: 'hash', url: '/loaded',
        routes: [{
          path: '/loaded',
          loader,
          ...(errorComponent ? { errorComponent } : {}),
          component: () => {
            const data = useLoaderData<{ title: string }>()

            // Reads its data as it is built: it is never built without.
            return h('h1', { title: data().title }, () => data().title)
          },
        }],
      })
      const { container, unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, null)))
      try {
        if (start === 'replace()') void router.replace('/loaded')
        await expect.poll(() => loader.mock.calls.length).toBe(1)
        expect(container.textContent).toBe('')
        resolve({ title: 'First result' })
        await expect.poll(() => container.querySelector('h1')?.textContent).toBe('First result')
        expect(loader).toHaveBeenCalledTimes(1)
      } finally {
        unmount()
        router.destroy()
      }
    })
  }
}
