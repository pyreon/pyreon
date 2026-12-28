/** @jsxImportSource @pyreon/solid-compat */
/** A body that throws, with no `<ErrorBoundary>` around it. With one: `pages/errors.jsx`. */
import { signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { createEffect, createMemo, createRenderEffect, onCleanup, onMount, render } from '../index'

it.each<[string, (read: () => number) => void]>([
  ['a memo', (read) => void createMemo(read)],
  ['a render effect', (read) => createRenderEffect(read)],
  ['an effect', (read) => createEffect(read)],
])('leaves nothing of %s behind, and the page names the component', (_name, watch) => {
  const report = spyOnErrors()
  const outside = signal(0)
  const log: string[] = []
  const Bad = () => {
    watch(() => outside())
    onMount(() => log.push('mount'))
    onCleanup(() => log.push('cleanup'))
    throw new Error('boom')
  }
  const page = document.createElement('div')
  const remove = render(() => <main><Bad /></main>, page)

  expect(page.querySelector('pre')?.textContent).toContain('[Bad] boom')
  expect(report.mock.calls.flat().join(' ')).toContain('<Bad> threw during setup')
  expect(log).toEqual(['cleanup'])
  expect(_hasSubscribers(outside)).toBe(false)
  remove()
  expect(log).toEqual(['cleanup'])
  report.mockRestore()
})
