/**
 * A hook lets go of its client when its component unmounts. The default entry
 * here (a DOM test or an app that runs it, outside any request), the browser
 * entry in `browser-entry.test.tsx`, a server render in
 * `shared-client-hooks.ssr.test.ts`.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { expect, it, vi } from 'vitest'
import * as hooks from '../index'
import { IsRestoringProvider } from '../is-restoring'
import { attached, everyHook, LATER, NOTHING, tick } from './fixtures/every-hook'

const { QueryClient, QueryClientProvider } = hooks
const EveryHook = everyHook(hooks)

it('nothing listens to the client or observes a query after the unmount', async () => {
  const client = new QueryClient()
  const el = document.createElement('div')
  const unmount = mount(h(QueryClientProvider, { client }, h(EveryHook, null)), el)
  await tick(20)
  expect(el.textContent).toBe(LATER)
  expect(attached(client)).toEqual({ observers: 4, queryListener: true, mutationListener: true })
  unmount()
  expect(attached(client)).toEqual(NOTHING)
})

it('nor when it unmounts while a persisted cache is still being restored', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const client = new QueryClient()
  const page = h(IsRestoringProvider, { value: true }, h(EveryHook, null))
  const unmount = mount(h(QueryClientProvider, { client }, page), document.createElement('div'))
  expect(attached(client), 'no query is observed before that').toMatchObject({ observers: 0 })
  unmount()
  expect(attached(client)).toEqual(NOTHING)
  expect(error).not.toHaveBeenCalled()
  error.mockRestore()
})
