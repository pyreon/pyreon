/**
 * Real-Chromium smoke test for `@pyreon/query`'s BROWSER build (#5019).
 *
 * `@pyreon/vite-plugin` gives every Vitest run the `pyreon-server` condition
 * (a DOM suite may also render on the server), so a plain
 * `import '@pyreon/query'` here would run the default entry. This file imports
 * `@pyreon/query/browser` explicitly: it is the build a production client
 * bundle gets, and it must work in a real browser on its own.
 */
import { h } from '@pyreon/core'
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@pyreon/query/browser'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { describe, expect, it } from 'vitest'

const until = async (check: () => boolean, ms = 2000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('@pyreon/query browser build in real Chromium', () => {
  it('is the browser build: TanStack methods run unwrapped', () => {
    expect(typeof document).toBe('object')
    expect(Object.getOwnPropertyNames(QueryClient.prototype)).toEqual(['constructor'])
    expect(new QueryClient().getQueryData).toBe(CoreQueryClient.prototype.getQueryData)
  })

  it('useQuery renders fetched data, and a mutation updates it', async () => {
    const client = new QueryClient()
    let server = 'first'
    const Posts = () => {
      const q = useQuery(() => ({ queryKey: ['post'], queryFn: async () => server }))
      const m = useMutation({
        mutationFn: async (next: string) => {
          server = next
        },
        onSuccess: () => client.invalidateQueries({ queryKey: ['post'] }),
      })

      return h('div', null, h('p', { id: 'v' }, () => q.data() ?? 'loading'), h('button', { onClick: () => m.mutate('second') }, 'go'))
    }
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(h(QueryClientProvider, { client }, h(Posts, null)), el)
    try {
      const text = () => el.querySelector('#v')!.textContent
      expect(text()).toBe('loading')
      await until(() => text() === 'first')
      el.querySelector('button')!.click()
      await until(() => text() === 'second')
    } finally {
      unmount()
      el.remove()
    }
  })
})
