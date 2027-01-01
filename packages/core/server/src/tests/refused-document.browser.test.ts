/**
 * The first page is refused in the browser (#5495), in documents of their own: the HTML of the server is a page that
 * works without the app, and a guard that sends the document elsewhere shows nothing on the way.
 */
import { afterEach, beforeEach, expect, it } from 'vitest'

const top = window as unknown as { ran: string[] }
let frame: HTMLIFrameElement

beforeEach(() => {
  top.ran = []
  frame = document.body.appendChild(document.createElement('iframe'))
})

afterEach(() => {
  frame.remove()
  document.cookie = 'pyreon_signed_out=; Path=/; Max-Age=0'
})

const doc = (): Document => frame.contentDocument!
const at = (): string => frame.contentWindow!.location.href.replace(window.location.origin, '')

/** Open `path` in the frame; done when its app has asked the guard. */
async function open(path: string): Promise<void> {
  frame.src = path
  await expect.poll(() => top.ran).toContain('guard')
  await settle()
}

const settle = () => new Promise((r) => setTimeout(r, 60))
const click = (selector: string): void => doc().querySelector<HTMLElement>(selector)!.click()

it('the page of the server stays, and nothing of the app runs in it', async () => {
  await open('/refused/page')
  expect(doc().querySelector('h1')?.textContent).toBe('Orders')
  click('#hash')
  await settle()
  expect(at()).toBe('/refused/page#end')
  expect(doc().querySelector('h1')?.textContent).toBe('Orders')
  expect(top.ran).toEqual(['guard'])
})

it.each([
  ['a link', '#link', 'link'],
  ['a form', 'button', 'form'],
])('%s of it works, and Back comes to a page that behaves the same', async (_what, selector, by) => {
  await open('/refused/page')
  click(selector)
  await expect.poll(at).toBe(`/refused/other?by=${by}`)
  await expect.poll(() => doc().querySelector('#other')).not.toBeNull()
  top.ran = []
  frame.contentWindow!.history.back()
  await expect.poll(() => top.ran).toContain('guard')
  await settle()
  expect(at()).toBe('/refused/page')
  expect(doc().querySelector('h1')?.textContent).toBe('Orders')
  expect(top.ran).toEqual(['guard'])
  click(selector)
  await expect.poll(at).toBe(`/refused/other?by=${by}`)
})

it.each(['/refused/page', '/refused/slowly'])('a page that must not stay (%s)', async (path) => {
  await open(path)
  expect(doc().querySelector('h1')?.textContent).toBe('Orders')
  await (frame.contentWindow as unknown as { reset(): Promise<void> }).reset()
  await expect.poll(() => doc().querySelector('[role=alert]')).not.toBeNull()
  expect(doc().querySelector('h1')).toBeNull()
  expect(top.ran.filter((what) => /component|effect|loader/.test(what))).toEqual([])
})

it.each([
  ['the address of another document', '/refused/leaves', 'address'],
  ['a page that is only islands', '/refused/leaves-empty', 'page'],
  ["a page that is only islands, with the server's HTML on the page", '/refused/leaves-page', 'page'],
])('a guard that returns %s (%s): nothing shows on the way', async (_what, path, by) => {
  frame.src = path
  await expect.poll(at).toBe(`/refused/other?by=${by}`)
  await expect.poll(() => doc().querySelector('#other')).not.toBeNull()
  expect(top.ran).toEqual([])
})
