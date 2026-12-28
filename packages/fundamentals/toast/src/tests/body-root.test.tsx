/** The toasts appear also when `document.body` itself is what the app hydrates or mounts in, wherever `<Toaster>` stands. */
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { query, queryOptional } from '@pyreon/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { _reset, toast } from '../toast'
import { Toaster } from '../toaster'

let end = (): void => {}

beforeEach(() => _reset())

afterEach(() => {
  end()
  end = () => {}
  _reset()
  document.body.innerHTML = ''
})

const Before = () => (
  <>
    <Toaster />
    <main>page</main>
  </>
)

const Inside = () => (
  <main>
    page
    <Toaster />
  </main>
)

const After = () => (
  <>
    <main>page</main>
    <Toaster />
  </>
)

function hydrated(Page: () => ReturnType<typeof After>, root: () => HTMLElement, html: string): () => void {
  document.body.innerHTML = html
  const mismatch = vi.fn()
  const off = onHydrationMismatch(mismatch)
  const dispose = hydrateRoot(root(), <Page />)
  off()
  expect(mismatch).not.toHaveBeenCalled()

  return dispose
}

const inBody = (Page: () => ReturnType<typeof After>) => () => hydrated(Page, () => document.body, '<main>page</main>')

const inElement = () => hydrated(After, () => query(document, '#app'), '<div id="app"><main>page</main></div>')

const starts: [string, () => () => void][] = [
  ['the body hydrates, Toaster before the page', inBody(Before)],
  ['the body hydrates, Toaster inside the page', inBody(Inside)],
  ['the body hydrates, Toaster after the page', inBody(After)],
  ['an element hydrates', inElement],
  ['the body mounts', () => mount(<After />, document.body)],
]

it.each(starts)('%s: a toast appears, and a click in it runs once', (_name, start) => {
  end = start()
  expect(document.querySelectorAll('main')).toHaveLength(1)
  const undo = vi.fn()
  toast('Hello', { duration: 0, action: { label: 'Undo', onClick: undo } })
  expect(query(document.body, '.pyreon-toast__message').textContent).toBe('Hello')
  query(document.body, '.pyreon-toast__action').click()
  expect(undo).toHaveBeenCalledTimes(1)
  query(document.body, '.pyreon-toast__dismiss').click()
  expect(query(document.body, '.pyreon-toast').className).toContain('pyreon-toast--exiting')
})

it.each(starts)('%s: the end of the app takes the region with it', (_name, start) => {
  end = start()
  toast('Hello', { duration: 0 })
  expect(queryOptional(document.body, '.pyreon-toast-container')).not.toBeNull()
  end()
  expect(queryOptional(document.body, '.pyreon-toast-container')).toBeNull()
  expect(document.body.innerHTML).not.toContain('portal')
})
