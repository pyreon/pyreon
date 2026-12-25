/**
 * Real-Chromium lock: a streamed page with two late `<Suspense>` boundaries
 * hydrates each one onto its own server content.
 *
 * The script that defines the swap helper used to stay in the page right
 * before the first boundary. Hydration met it there, built that boundary
 * again, and gave the first boundary's server nodes to the second: text typed
 * into the first field before hydration ended up in the second.
 *
 * `renderToStream` does not run in the page, so the bytes come from
 * `fixtures/stream-swap.json`, which `stream-swap-fixture.test.ts` keeps equal
 * to what the renderer writes.
 */
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { streamSwapList, streamSwapPage } from './_stream-swap-page'
import fixture from './fixtures/stream-swap.json'

/** Parse `html` as a document of its own, so that the browser runs its scripts as it would while a page loads. */
async function parsed(html: string): Promise<HTMLElement> {
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const loaded = new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
  frame.srcdoc = `<!doctype html><html><body>${html}</body></html>`
  await loaded
  const host = document.createElement('div')
  // A copy: in WebKit an adopted node stays an instance of the frame's `Element`, and `userEvent` refuses it.
  host.append(...document.importNode(frame.contentDocument!.body, true).childNodes)
  frame.remove()

  return host
}

/** The same, with the second boundary still on its way when `meanwhile` runs. */
function parsedInTwoParts(html: string, meanwhile: (page: Document) => void): HTMLElement {
  const second = html.indexOf('<template id="pyreon-t-1">')
  const frame = document.createElement('iframe')
  document.body.appendChild(frame)
  const page = frame.contentDocument!
  page.open()
  page.write(`<!doctype html><html><body>${html.slice(0, second)}`)
  meanwhile(page)
  page.write(`${html.slice(second)}</body></html>`)
  page.close()
  const host = document.createElement('div')
  host.append(...document.adoptNode(page.body).childNodes)
  frame.remove()

  return host
}

/** Hydrate `host`: each field is the server's own, and only the first holds the text. */
function expectTextStays(host: HTMLElement): void {
  const server = [...host.querySelectorAll('input')]
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch((ctx) => void mismatches.push(ctx))
  const dispose = hydrateRoot(host, streamSwapPage())
  stop()

  const hydrated = [...host.querySelectorAll('input')]
  expect(hydrated.map((input) => [input.name, input.value])).toEqual([
    ['first', 'typed early'],
    ['second', ''],
  ])
  expect(hydrated.every((input, i) => input === server[i])).toBe(true)
  expect(mismatches).toEqual([])
  dispose()
  host.remove()
}

it('two late boundaries: text typed before hydration stays in its field', async () => {
  const host = await parsed(fixture.stream)
  document.body.appendChild(host)
  const server = [...host.querySelectorAll('input')]
  expect(server.map((input) => input.name)).toEqual(['first', 'second'])
  await userEvent.type(server[0]!, 'typed early')
  expectTextStays(host)
})

it('text typed while the second boundary is still on its way stays in its field', () => {
  const host = parsedInTwoParts(fixture.stream, (page) => {
    expect(page.body.textContent).toContain('loading second')
    page.querySelector('input')!.value = 'typed early'
  })
  document.body.appendChild(host)
  expectTextStays(host)
})

it('a boundary that arrives in a row of a list leaves each row with its one cell', async () => {
  const host = await parsed(fixture.list)
  document.body.appendChild(host)
  const rows = (): string[] => [...host.querySelectorAll('li')].map((row) => row.textContent)
  const server = [...host.querySelectorAll('span')]
  expect(host.querySelector('main > b')?.textContent).toBe('data')
  expect(rows()).toEqual(['row 0', 'row 1', 'row 2'])
  const mismatches: unknown[] = []
  const stop = onHydrationMismatch((ctx) => void mismatches.push(ctx))
  const onCell = vi.fn()
  const dispose = hydrateRoot(host, streamSwapList(undefined, onCell))
  await vi.waitFor(() => expect(onCell).toHaveBeenCalledTimes(3))
  stop()
  expect(rows()).toEqual(['row 0', 'row 1', 'row 2'])
  expect([...host.querySelectorAll('span')].every((cell, i) => cell === server[i])).toBe(true)
  expect(mismatches).toEqual([])
  dispose()
  host.remove()
})
