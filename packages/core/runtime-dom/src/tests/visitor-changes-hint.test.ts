/**
 * The compiler asks for `trackVisitorChanges()` when it sees a form field. For one it
 * cannot see, a development build says what to do. A module of its own per test: both
 * the call and the hint count once for an app.
 */
import { diagnoseError } from '@pyreon/compiler/diagnose'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const warn = vi.fn()

beforeEach(() => {
  vi.resetModules()
  vi.spyOn(console, 'warn').mockImplementation(warn)
})

afterEach(() => {
  vi.restoreAllMocks()
  warn.mockReset()
})

/** Hydrates `<Dynamic component={tag}>` over each piece of server markup, one page after the other. */
async function hydrate(pages: [tag: string, html: string][], hasCall = false): Promise<string[]> {
  const { Dynamic, h } = await import('@pyreon/core')
  const { hydrateRoot, trackVisitorChanges } = await import('../index')
  if (hasCall) trackVisitorChanges()
  for (const [component, html] of pages) {
    const host = document.createElement('div')
    host.innerHTML = html
    const type = host.querySelector('input')?.type
    hydrateRoot(host, h(Dynamic, { component, ...(type && { type }) }))()
  }

  return warn.mock.calls.map(([text]) => String(text))
}

it.each(['input', 'textarea', 'select'])('names the call for an <%s> that no compiler saw, once', async (tag) => {
  const html = tag === 'input' ? '<input type="text">' : `<${tag}></${tag}>`
  const said = await hydrate([[tag, html], [tag, html]])
  expect(said).toEqual([expect.stringContaining(`into this <${tag}> before the page is hydrated is lost`)])
  expect(diagnoseError(said[0]!)?.fix).toContain('trackVisitorChanges()')
})

it('says nothing when the app made the call', async () => {
  expect(await hydrate([['textarea', '<textarea></textarea>']], true)).toEqual([])
})

it('says nothing about an element that nobody can fill in', async () => {
  expect(await hydrate([['button', '<button></button>'], ['input', '<input type="hidden">']])).toEqual([])
})
