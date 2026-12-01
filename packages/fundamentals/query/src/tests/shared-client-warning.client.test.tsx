/**
 * The shared-`QueryClient` dev warning (see `ssr-request-scope.ssr.test.ts`)
 * is about SERVER requests. In a browser one process serves one user, so a
 * client at module scope is the correct shape and must never warn — however
 * many times it is mounted, remounted or read.
 */
import { mount } from '@pyreon/runtime-dom'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineQueryClient, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '../index'

const moduleClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

it('a module-scope client mounted repeatedly in the browser never warns', async () => {
  for (let i = 0; i < 3; i++) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={moduleClient}>
        {() => {
          const q = useQuery(() => ({ queryKey: ['k'], queryFn: async () => i }))
          return <p>{() => String(q.data())}</p>
        }}
      </QueryClientProvider>,
      el,
    )
    await new Promise((r) => setTimeout(r, 0))
    unmount()
    el.remove()
  }
  expect(warn.mock.calls.filter((c) => String(c[0]).includes('QueryClient'))).toEqual([])
})

it('in the browser useQueryClient returns the provided client itself', () => {
  const seen: unknown[] = []
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(
    <QueryClientProvider client={moduleClient}>
      {() => {
        seen.push(useQueryClient())
        return null
      }}
    </QueryClientProvider>,
    el,
  )
  unmount()
  el.remove()
  expect(seen).toEqual([moduleClient])
})

it('defineQueryClient gives ONE client per app in the browser, however often it is called', () => {
  let made = 0
  const getQueryClient = defineQueryClient(() => {
    made++
    return new QueryClient()
  })
  expect(getQueryClient()).toBe(getQueryClient())
  expect(made).toBe(1)
})
